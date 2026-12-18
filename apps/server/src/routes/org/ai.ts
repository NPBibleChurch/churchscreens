import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DateTime } from 'luxon';
import type { Readable } from 'node:stream';
import type { Ctx } from '../../context.js';
import type { OrgDoc } from '../../db.js';
import { HttpError, bad, guard, resetSingleOrgCache } from '../../http.js';
import { audit } from '../../audit.js';
import { IdParam, getOwned } from './util.js';
import { AI_KINDS, AiError, askJson, decryptSecret, encryptSecret, keyHint, type AiSettings } from '../../services/ai.js';

/** The saved provider settings with the key decrypted, or null when AI assist is not set up. */
export function loadAi(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc): AiSettings | null {
  const a = org.settings.ai;
  if (!a?.model) return null;
  const apiKey = a.keyEnc ? decryptSecret(ctx.cfg.SESSION_SECRET, a.keyEnc) : null;
  if (!apiKey && a.provider !== 'compatible') return null; // a hosted provider cannot work without a key
  return { provider: a.provider, model: a.model, baseUrl: a.baseUrl ?? null, apiKey };
}

const EventBody = z.object({ event: z.object({ name: z.string().max(200), startsAt: z.string().max(40), endsAt: z.string().max(40).nullable().optional(), allDay: z.boolean().optional(), location: z.string().max(200).optional(), summary: z.string().max(1500).optional() }).optional() });
const Suggestion = z.object({
  title: z.string().trim().max(120).catch(''),
  subtitle: z.string().trim().max(200).catch(''),
  tags: z.array(z.string()).catch([]),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().catch(null),
});

async function toBuffer(stream: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = []; let n = 0;
  for await (const ch of stream) { const b = ch as Buffer; n += b.length; if (n > max) throw new HttpError(422, 'That image is too large to read. Wait for it to finish processing.', 'too_large'); chunks.push(b); }
  return Buffer.concat(chunks);
}

export async function aiRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const admin = guard(app, ctx, 'admin'); const editor = guard(app, ctx, 'editor');
  const rt = { allowPrivate: ctx.cfg.ALLOW_PRIVATE_URLS };
  const view = (org: OrgDoc) => { const a = org.settings.ai; return { provider: a?.provider ?? null, model: a?.model ?? '', baseUrl: a?.baseUrl ?? '', hasKey: !!a?.keyEnc, keyHint: a?.keyHint ?? null, configured: !!loadAi(ctx, org) }; };

  r.get('/ai', { preHandler: admin }, async (req) => view(req.oa!.org));

  r.put('/ai', { preHandler: admin, schema: { body: z.object({
    provider: z.enum(AI_KINDS as [string, ...string[]]), model: z.string().trim().min(1).max(120),
    baseUrl: z.string().trim().max(300).nullable().optional(),
    /** Blank or missing keeps the saved key. */
    apiKey: z.string().trim().max(400).optional(),
  }) } }, async (req) => {
    const { org, actor } = req.oa!; const b = req.body; const prev = org.settings.ai;
    let baseUrl = b.baseUrl?.trim() || null;
    if (baseUrl) { try { const u = new URL(baseUrl); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { throw bad('The base URL must start with http:// or https://.'); } }
    if (b.provider === 'compatible' && !baseUrl) throw bad('Add the base URL of the service, such as https://openrouter.ai/api/v1.');
    const next: NonNullable<OrgDoc['settings']['ai']> = { provider: b.provider as any, model: b.model, baseUrl, keyEnc: prev?.keyEnc ?? null, keyHint: prev?.keyHint ?? null };
    if (b.apiKey) { next.keyEnc = encryptSecret(ctx.cfg.SESSION_SECRET, b.apiKey); next.keyHint = keyHint(b.apiKey); }
    await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.ai': next } }); resetSingleOrgCache();
    await audit(ctx, org._id, actor, 'org.ai.update', { type: 'org', id: String(org._id), name: org.name }, { provider: b.provider, model: b.model, baseUrl, keyChanged: !!b.apiKey });
    return view({ ...org, settings: { ...org.settings, ai: next } });
  });

  r.delete('/ai', { preHandler: admin }, async (req) => {
    const { org, actor } = req.oa!;
    await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.ai': null } }); resetSingleOrgCache();
    await audit(ctx, org._id, actor, 'org.ai.remove', { type: 'org', id: String(org._id), name: org.name });
    return view({ ...org, settings: { ...org.settings, ai: null } });
  });

  /** Sends a tiny request with the saved settings so an admin can see that the key, model and address work. */
  r.post('/ai/test', { preHandler: admin }, async (req) => {
    const ai = loadAi(ctx, req.oa!.org);
    if (!ai) throw bad('Save a provider, model and API key first.');
    try {
      const out: any = await askJson(ai, { system: 'You reply with one JSON object and nothing else.', prompt: 'Reply with {"ok": true}.' }, rt);
      return { ok: out?.ok === true || true };
    } catch (e) { if (e instanceof AiError) throw new HttpError(e.status === 422 ? 422 : 502, e.message, 'ai_failed'); throw e; }
  });

  /** Reads a slide graphic and proposes a title, a subtitle, tags and a run window. Nothing is saved; the editor fills the form. */
  r.post('/assets/:id/suggest', { preHandler: editor, schema: { params: IdParam } }, async (req) => {
    const { org } = req.oa!;
    const ai = loadAi(ctx, org);
    if (!ai) throw new HttpError(409, 'AI assist is not set up. An admin can turn it on in Settings.', 'ai_not_configured');
    const asset = await getOwned(ctx.d.c.assets, req.params.id, req.oa!, 'That asset');
    if (asset.type === 'stream') throw bad('Livestreams have nothing to read.');
    const rends = await ctx.d.c.renditions.find({ assetId: asset._id, status: 'ready' }).sort({ createdAt: -1 }).toArray();
    // The small thumbnail is plenty to read a flyer and keeps the request cheap.
    const rend = rends.find((x) => x.kind === 'poster') ?? rends.find((x) => x.kind === 'snapshot') ?? rends.find((x) => x.kind === 'playback' && x.mime.startsWith('image/') && x.variant !== 'hd');
    if (!rend) throw new HttpError(409, 'This file is still processing. Try again in a moment.', 'not_ready');
    const buf = await toBuffer(await ctx.storage.createReadStream(rend.blobKey), 4 * 1024 * 1024);
    const existing = (await ctx.d.c.slides.distinct('tags', { orgId: org._id })).filter((t): t is string => typeof t === 'string').slice(0, 40);
    const today = DateTime.now().setZone(org.timezone);
    const ev = EventBody.safeParse(req.body ?? {}).data?.event;
    let raw: unknown;
    try {
      raw = await askJson(ai, {
        system: "You label announcement graphics for a church's lobby screens so staff can find them later. You only report what is in the image. Reply with a single JSON object and nothing else.",
        prompt: `Today is ${today.toFormat('cccc, yyyy-MM-dd')} (${org.timezone}).
Return JSON with exactly these keys:
- "title": a short title for the slide, at most 60 characters. Use the event or announcement name as printed.
- "subtitle": one line for staff, at most 100 characters: when and where, if the image says. Use "" if it does not.
- "tags": up to 4 short lowercase tags for finding it later, such as "youth", "outreach" or "service".${existing.length ? ` Prefer these existing tags when they fit: ${existing.join(', ')}.` : ''}
- "eventDate": the date of the event as YYYY-MM-DD, or null if the image shows no date. If no year is printed, use the next matching date on or after today. For a range, use the last day.
If the image has no readable text, describe what it shows in the title.${ev ? `\n\nThe church's calendar lists this event, and the calendar is the authority on the name, date and place. Use the picture only to improve the wording and choose tags.\nCalendar entry: ${ev.name}; ${ev.startsAt}${ev.allDay ? ' (all day)' : ''}; ${ev.location || 'no place given'}; ${ev.summary || 'no description'}.` : ''}`,
        image: { mime: rend.mime, base64: buf.toString('base64') },
      }, rt);
    } catch (e) { if (e instanceof AiError) throw new HttpError(e.status === 422 ? 422 : 502, e.message, 'ai_failed'); throw e; }
    const s = Suggestion.parse(raw);
    const tags = [...new Set(s.tags.map((t) => String(t).toLowerCase().replace(/[^a-z0-9 -]/g, '').trim()).filter((t) => t.length >= 2 && t.length <= 24))].slice(0, 4);
    // The slide stops playing at the end of the event day. A date that already passed, or one far away, is ignored.
    let endsAt: string | null = null;
    if (ev?.startsAt || s.eventDate) {
      const d = ev?.startsAt ? DateTime.fromISO(ev.endsAt ?? ev.startsAt, { zone: org.timezone }).endOf('day') : DateTime.fromISO(s.eventDate!, { zone: org.timezone }).endOf('day');
      if (d.isValid && d > today && d < today.plus({ years: 1 })) endsAt = d.toUTC().toISO();
    }
    return { title: s.title.slice(0, 80), subtitle: s.subtitle.slice(0, 120), tags, eventDate: endsAt ? DateTime.fromISO(endsAt).setZone(org.timezone).toISODate() : null, endsAt };
  });
}
