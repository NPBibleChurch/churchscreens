import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { DateTime } from 'luxon';
import { BoardConfigSchema, PcoOptionsSchema, type CalEvent } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import type { OrgDoc } from '../../db.js';
import { HttpError, bad, guard, notFound, resetSingleOrgCache } from '../../http.js';
import { audit } from '../../audit.js';
import { IdParam, changed, toOid } from './util.js';
import { createAssetFromFile, assetsJson } from './assets.js';
import { assertPublicUrl } from '../../services/snapshot.js';
import { encryptSecret } from '../../services/secrets.js';
import { AiError, askJson } from '../../services/ai.js';
import { loadAi } from './ai.js';
import { authorizeUrl, clearPcoCache, filtersFrom, listEvents, listTags, oauthAvailable, pcoConnected, pcoOptions, signState, whoami, type PcoCred } from '../../services/pco.js';
import { computeBoard, createBoardAsset, parseConfig, refreshBoard, waitReady } from '../../services/board.js';

const MAX_IMAGE = 15 * 1024 * 1024;

/** What the browser may know about the connection. Never the credentials. */
export function pcoView(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc, withHint = false) {
  const p = org.settings.pco;
  return { connected: !!p?.credEnc, kind: p?.kind ?? null, account: p?.account ?? null, hint: withHint ? p?.hint ?? null : null, connectedAt: p?.connectedAt ? new Date(p.connectedAt).toISOString() : null, oauthAvailable: oauthAvailable(ctx.cfg), options: pcoOptions(org) };
}

async function download(url: string, allowPrivate: boolean): Promise<{ buf: Buffer; mime: string }> {
  let u = url;
  for (let hop = 0; hop < 4; hop++) {
    const parsed = await assertPublicUrl(u, allowPrivate).catch((e) => { throw new HttpError(422, String(e.message), 'bad_url'); });
    if (parsed.protocol !== 'https:' && !allowPrivate) throw new HttpError(422, 'The image address must be https.', 'bad_url');
    const res = await fetch(parsed, { redirect: 'manual', signal: AbortSignal.timeout(25_000), headers: { 'user-agent': 'ChurchScreens' } }).catch(() => { throw new HttpError(502, 'Could not download the image.', 'image_failed'); });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location')!, parsed).toString(); continue; }
    if (!res.ok) throw new HttpError(502, 'Could not download the image.', 'image_failed');
    const mime = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(mime)) throw new HttpError(422, 'That event’s image is not a picture ChurchScreens can use.', 'image_failed');
    const chunks: Buffer[] = []; let n = 0;
    for await (const c of res.body as any) { n += c.length; if (n > MAX_IMAGE) throw new HttpError(422, 'That image is too large.', 'too_large'); chunks.push(Buffer.from(c)); }
    return { buf: Buffer.concat(chunks), mime };
  }
  throw new HttpError(502, 'Too many redirects while downloading the image.', 'image_failed');
}
const EXT: Record<string, string> = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' };

const EventCtx = z.object({ name: z.string().max(200), startsAt: z.string().max(40), endsAt: z.string().max(40).nullable().optional(), allDay: z.boolean().optional(), location: z.string().max(200).optional(), summary: z.string().max(1500).optional() });
export type EventContext = z.infer<typeof EventCtx>;

export async function pcoRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const admin = guard(app, ctx, 'admin'); const editor = guard(app, ctx, 'editor');
  const boardOn = (org: OrgDoc) => { need(org); if (!pcoOptions(org).boardEnabled) throw new HttpError(409, 'Calendar slides are turned off. An admin can turn them on in Settings.', 'board_disabled'); };
  const need = (org: OrgDoc) => { if (!pcoConnected(org)) throw new HttpError(409, 'Planning Center is not connected. An admin can connect it in Settings.', 'pco_not_connected'); };
  const persist = async (org: OrgDoc, patch: Record<string, unknown>) => { await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: patch }); resetSingleOrgCache(); clearPcoCache(org._id); };

  r.get('/pco', { preHandler: admin }, async (req) => pcoView(ctx, req.oa!.org, true));

  /** Personal access token: the church pastes the Application ID and Secret from api.planningcenteronline.com/personal_access_tokens. */
  r.put('/pco/token', { preHandler: admin, schema: { body: z.object({ appId: z.string().trim().min(8).max(200), secret: z.string().trim().min(8).max(300) }) } }, async (req) => {
    const { org, actor } = req.oa!; const b = req.body;
    const cred: PcoCred = { kind: 'token', appId: b.appId, secret: b.secret };
    const probe: OrgDoc = { ...org, settings: { ...org.settings, pco: { kind: 'token', credEnc: encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify(cred)), hint: `…${b.secret.slice(-4)}`, connectedAt: new Date() } } };
    const who = await whoami(ctx, probe); // throws a readable error if Planning Center rejects it
    await persist(org, { 'settings.pco': { ...probe.settings.pco, account: who.account, options: org.settings.pco?.options ?? {} } });
    await audit(ctx, org._id, actor, 'org.pco.connect', { type: 'org', id: String(org._id), name: org.name }, { kind: 'token' });
    return pcoView(ctx, { ...probe, settings: { ...probe.settings, pco: { ...probe.settings.pco!, account: who.account } } }, true);
  });

  r.post('/pco/oauth/start', { preHandler: admin }, async (req) => {
    if (!oauthAvailable(ctx.cfg)) throw bad('This server has no Planning Center app configured. Use a personal access token instead.', 'pco_no_oauth');
    return { url: authorizeUrl(ctx, signState(ctx, { orgId: String(req.oa!.org._id), userId: req.oa!.actor.userId })) };
  });

  r.post('/pco/test', { preHandler: admin }, async (req) => { const { org } = req.oa!; need(org); const w = await whoami(ctx, org); return { ok: true, account: w.account }; });

  r.delete('/pco', { preHandler: admin }, async (req) => {
    const { org, actor } = req.oa!;
    await persist(org, { 'settings.pco': null });
    await audit(ctx, org._id, actor, 'org.pco.disconnect', { type: 'org', id: String(org._id), name: org.name });
    return pcoView(ctx, { ...org, settings: { ...org.settings, pco: null } });
  });

  r.put('/pco/options', { preHandler: admin, schema: { body: PcoOptionsSchema } }, async (req) => {
    const { org } = req.oa!; need(org);
    await persist(org, { 'settings.pco.options': req.body });
    return pcoView(ctx, { ...org, settings: { ...org.settings, pco: { ...org.settings.pco!, options: req.body } } });
  });

  // ---- reading the calendar ----
  r.get('/calendar/tags', { preHandler: editor, schema: { querystring: z.object({ refresh: z.coerce.boolean().optional() }) } }, async (req) => { need(req.oa!.org); return listTags(ctx, req.oa!.org, {}, !!req.query.refresh); });

  r.get('/calendar/events', { preHandler: editor, schema: { querystring: z.object({ days: z.coerce.number().int().min(1).max(365).default(90), q: z.string().max(100).optional(), refresh: z.coerce.boolean().optional() }) } }, async (req) => {
    const { org } = req.oa!; need(org); const { days, q } = req.query;
    let evs = await listEvents(ctx, org, { until: Date.now() + days * 86400_000, filters: filtersFrom(pcoOptions(org)), force: !!req.query.refresh });
    if (q?.trim()) { const n = q.trim().toLowerCase(); evs = evs.filter((e) => `${e.name} ${e.location} ${e.summary}`.toLowerCase().includes(n)); }
    return { events: evs.slice(0, 300), options: pcoOptions(org) };
  });

  /** Brings an event's Church Center picture into the media library so it can be a slide's graphic. */
  r.post('/calendar/events/:id/image', { preHandler: editor, schema: { params: z.object({ id: z.string().min(1).max(40) }) } }, async (req, reply) => {
    const oa = req.oa!; need(oa.org);
    const evs = await listEvents(ctx, oa.org, { until: Date.now() + 365 * 86400_000, filters: filtersFrom(pcoOptions(oa.org)) });
    const ev = evs.find((e) => e.id === req.params.id) ?? (() => { throw notFound('That event'); })();
    if (!ev.imageUrl) throw new HttpError(409, 'That event has no image in Planning Center.', 'no_image');
    const { buf, mime } = await download(ev.imageUrl, ctx.cfg.ALLOW_PRIVATE_URLS);
    const filename = `${ev.name.replace(/[^\w ]+/g, '').trim().slice(0, 60) || 'event'}${EXT[mime]}`;
    const tmp = path.join(ctx.cfg.tmpPathAbs, `pco-${crypto.randomBytes(6).toString('hex')}${EXT[mime]}`);
    await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true });
    await fsp.writeFile(tmp, buf);
    try { const asset = await createAssetFromFile(ctx, oa, { tmpPath: tmp, filename, mime, name: ev.name.slice(0, 100), tags: ['planning-center'] }); changed(ctx, oa, 'asset', false); reply.code(201); return (await assetsJson(ctx, [asset]))[0]; }
    finally { await fsp.rm(tmp, { force: true }); }
  });

  /** With AI assist on, turns the raw calendar entry into a tidy title, a one-line subtitle and tags. */
  r.post('/calendar/describe', { preHandler: editor, schema: { body: z.object({ event: EventCtx }) } }, async (req) => {
    const { org } = req.oa!; const ai = loadAi(ctx, org);
    if (!ai) throw new HttpError(409, 'AI assist is not set up.', 'ai_not_configured');
    const e = req.body.event; const existing = (await ctx.d.c.slides.distinct('tags', { orgId: org._id })).filter((t): t is string => typeof t === 'string').slice(0, 40);
    try {
      const raw: any = await askJson(ai, {
        system: "You write labels for a church's lobby screens. You only use facts in the calendar entry. Reply with a single JSON object and nothing else.",
        prompt: `Calendar entry:\nName: ${e.name}\nWhen: ${e.startsAt}${e.endsAt ? ` to ${e.endsAt}` : ''}${e.allDay ? ' (all day)' : ''} (${org.timezone})\nWhere: ${e.location || 'not given'}\nDescription: ${e.summary || 'none'}\n\nReturn JSON with exactly these keys:\n- "title": a short, clear slide title, at most 60 characters. Keep the event's own name; drop internal notes such as room setup or "(reserved)".\n- "subtitle": one line for staff, at most 100 characters.\n- "tags": up to 4 short lowercase tags.${existing.length ? ` Prefer these existing tags when they fit: ${existing.join(', ')}.` : ''}`,
      }, { allowPrivate: ctx.cfg.ALLOW_PRIVATE_URLS });
      const tags = [...new Set((Array.isArray(raw.tags) ? raw.tags : []).map((t: unknown) => String(t).toLowerCase().replace(/[^a-z0-9 -]/g, '').trim()).filter((t: string) => t.length >= 2 && t.length <= 24))].slice(0, 4);
      return { title: String(raw.title ?? '').trim().slice(0, 80), subtitle: String(raw.subtitle ?? '').trim().slice(0, 120), tags };
    } catch (err) { if (err instanceof AiError) throw new HttpError(err.status === 422 ? 422 : 502, err.message, 'ai_failed'); throw err; }
  });

  // ---- "This week at church" slides ----
  const BoardBody = z.object({ config: z.record(z.string(), z.unknown()) });
  const boardJson = (b: any) => ({ slideId: b.slideId, config: parseConfig(b.config), lastRenderedAt: b.lastRenderedAt?.toISOString?.() ?? null, lastCheckedAt: b.lastCheckedAt?.toISOString?.() ?? null, eventCount: b.eventCount ?? null, error: b.error ?? null, updating: !!b.pendingAssetId });
  const cfgOf = (raw: Record<string, unknown>) => { const p = BoardConfigSchema.safeParse(raw); if (!p.success) throw bad(`${p.error.issues[0]?.path.join('.') || 'Settings'}: ${p.error.issues[0]?.message ?? 'not valid'}`); return p.data; };

  /** A picture of what the slide would show right now, without saving anything. */
  r.post('/calendar-boards/preview', { preHandler: editor, schema: { body: BoardBody } }, async (req) => {
    const { org } = req.oa!; boardOn(org); const cfg = cfgOf(req.body.config);
    const c = await computeBoard(ctx, org, cfg, { draw: true });
    return { image: `data:image/jpeg;base64,${(await (await import('sharp')).default(c.png!).resize(1280).jpeg({ quality: 82 }).toBuffer()).toString('base64')}`, shown: c.sel.shown.length, total: c.sel.total };
  });

  r.post('/calendar-boards', { preHandler: editor, schema: { body: z.object({ config: z.record(z.string(), z.unknown()), title: z.string().trim().min(1).max(100).optional(), tags: z.array(z.string()).max(20).default([]), durationSec: z.number().int().min(3).max(600).nullable().optional() }) } }, async (req, reply) => {
    const oa = req.oa!; boardOn(oa.org); const cfg = cfgOf(req.body.config);
    const first = await computeBoard(ctx, oa.org, cfg, { draw: true }); // fails first, before anything is saved, if Planning Center is unreachable
    const now = new Date(); const slideId = new ObjectId();
    const asset = await createBoardAsset(ctx, oa.org, oa.actor.userId, cfg, first.png!);
    await waitReady(ctx, asset._id, 20_000);
    await ctx.d.c.slides.insertOne({ _id: slideId, orgId: oa.org._id, assetId: String(asset._id), title: req.body.title ?? (cfg.title || 'This week at church'), kicker: null, durationSec: req.body.durationSec ?? 15, fit: 'cover', window: {}, tags: req.body.tags, status: 'draft', createdBy: oa.actor.userId, createdAt: now, updatedAt: now } as any);
    await ctx.d.c.boards.insertOne({ _id: new ObjectId(), orgId: oa.org._id, slideId: String(slideId), config: cfg as any, createdBy: oa.actor.userId, createdAt: now, updatedAt: now, lastHash: first.hash, lastRenderedAt: now, lastCheckedAt: now, eventCount: first.sel.total });
    await audit(ctx, oa.org._id, oa.actor, 'slide.create', { type: 'slide', id: String(slideId), name: req.body.title ?? cfg.title }, { source: 'planning-center' });
    changed(ctx, oa, 'slide'); reply.code(201);
    return { slideId: String(slideId) };
  });

  r.get('/calendar-boards/:id', { preHandler: guard(app, ctx, 'viewer'), schema: { params: IdParam } }, async (req) => {
    const b = await ctx.d.c.boards.findOne({ slideId: req.params.id, orgId: req.oa!.org._id }); if (!b) throw notFound('That calendar slide');
    return boardJson(b);
  });

  r.put('/calendar-boards/:id', { preHandler: editor, schema: { params: IdParam, body: BoardBody } }, async (req) => {
    const oa = req.oa!; boardOn(oa.org); const cfg = cfgOf(req.body.config);
    const b = await ctx.d.c.boards.findOne({ slideId: req.params.id, orgId: oa.org._id }); if (!b) throw notFound('That calendar slide');
    await ctx.d.c.boards.updateOne({ _id: b._id }, { $set: { config: cfg as any, updatedAt: new Date() } });
    await refreshBoard(ctx, oa.org, { ...b, config: cfg as any }, { force: true, wait: true });
    return boardJson((await ctx.d.c.boards.findOne({ _id: b._id }))!);
  });

  r.post('/calendar-boards/:id/refresh', { preHandler: editor, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; boardOn(oa.org); const b = await ctx.d.c.boards.findOne({ slideId: req.params.id, orgId: oa.org._id }); if (!b) throw notFound('That calendar slide');
    clearPcoCache(oa.org._id); await refreshBoard(ctx, oa.org, b, { force: true, wait: true });
    return boardJson((await ctx.d.c.boards.findOne({ _id: b._id }))!);
  });

  /** Stops updating the slide. Its current picture stays as an ordinary slide. */
  r.delete('/calendar-boards/:id', { preHandler: editor, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const b = await ctx.d.c.boards.findOne({ slideId: req.params.id, orgId: oa.org._id }); if (!b) throw notFound('That calendar slide');
    await ctx.d.c.boards.deleteOne({ _id: b._id });
    if (b.pausedByBoard) await ctx.d.c.slides.updateOne({ _id: toOid(b.slideId), pausedBy: 'calendar' }, { $set: { pausedAt: null, pausedBy: null } });
    const a = await ctx.d.c.slides.findOne({ _id: toOid(b.slideId) }); if (a) await ctx.d.c.assets.updateOne({ _id: toOid(a.assetId) }, { $pull: { tags: 'calendar-board' } as any });
    changed(ctx, oa, 'slide'); return { ok: true };
  });
}
