import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { SlideInput, SlidePatch, SlideWindow, formatWindow, humanDateTime, isInWindow } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import type { SlideDoc, SlideFields, AssetDoc } from '../../db.js';
import { HttpError, bad, forbidden, guard, isAdmin, notFound, type OrgAuth } from '../../http.js';
import { audit } from '../../audit.js';
import type { EmailContent } from '../../emailTemplate.js';
import { IdParam, changed, getOwned, toOid, blobUrl } from './util.js';
import { assetsJson } from './assets.js';
import { emitHook } from '../../services/webhooks.js';

const FIELDS: (keyof SlideFields)[] = ['assetId', 'title', 'kicker', 'durationSec', 'fit', 'window', 'tags'];
const normWindow = (w: any) => {
  if (!w) return {};
  const o: any = {};
  if (w.startsAt) o.startsAt = new Date(w.startsAt).toISOString();
  if (w.endsAt) o.endsAt = new Date(w.endsAt).toISOString();
  if (w.daysOfWeek?.length) o.daysOfWeek = [...w.daysOfWeek].sort();
  if (w.timeOfDay?.length) o.timeOfDay = w.timeOfDay;
  return o;
};

function diffFields(live: SlideFields, rev: Partial<SlideFields>, assetNames: Record<string, string>, tz: string) {
  const out: { field: string; from: string; to: string }[] = [];
  const dt = (iso?: string) => (iso ? humanDateTime(iso, tz).replace(/^\w+, /, '').replace(' at ', ', ') : 'None');
  if (rev.assetId && rev.assetId !== live.assetId) out.push({ field: 'Graphic', from: assetNames[live.assetId] ?? 'Previous', to: assetNames[rev.assetId] ?? 'New' });
  if (rev.title !== undefined && rev.title !== live.title) out.push({ field: 'Title', from: live.title, to: rev.title });
  if (rev.kicker !== undefined && (rev.kicker ?? '') !== (live.kicker ?? '')) out.push({ field: 'Subtitle', from: live.kicker || 'None', to: rev.kicker || 'None' });
  if (rev.durationSec !== undefined && (rev.durationSec ?? null) !== (live.durationSec ?? null)) out.push({ field: 'Duration', from: live.durationSec ? `${live.durationSec} s` : 'Default', to: rev.durationSec ? `${rev.durationSec} s` : 'Default' });
  if (rev.fit && rev.fit !== live.fit) out.push({ field: 'Fit', from: live.fit, to: rev.fit });
  if (rev.window) {
    const a: any = live.window ?? {}; const b: any = rev.window;
    if ((a.startsAt ?? '') !== (b.startsAt ?? '')) out.push({ field: 'Run window starts', from: dt(a.startsAt), to: dt(b.startsAt) });
    if ((a.endsAt ?? '') !== (b.endsAt ?? '')) out.push({ field: 'Run window ends', from: dt(a.endsAt), to: dt(b.endsAt) });
    if (JSON.stringify(a.daysOfWeek ?? []) !== JSON.stringify(b.daysOfWeek ?? [])) out.push({ field: 'Days', from: formatWindow({ daysOfWeek: a.daysOfWeek }).replace(/^Always · /, '').replace('Always', 'Every day'), to: formatWindow({ daysOfWeek: b.daysOfWeek }).replace(/^Always · /, '').replace('Always', 'Every day') });
    if (JSON.stringify(a.timeOfDay ?? []) !== JSON.stringify(b.timeOfDay ?? [])) out.push({ field: 'Times', from: a.timeOfDay?.map((t: any) => `${t.start}–${t.end}`).join(', ') || 'All day', to: b.timeOfDay?.map((t: any) => `${t.start}–${t.end}`).join(', ') || 'All day' });
  }
  if (rev.tags && JSON.stringify([...live.tags].sort()) !== JSON.stringify([...rev.tags].sort())) out.push({ field: 'Tags', from: live.tags.join(', ') || 'None', to: rev.tags.join(', ') || 'None' });
  return out;
}

export async function slideRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const editor = guard(app, ctx, 'editor'); const admin = guard(app, ctx, 'admin');

  const statusesOf = (s: SlideDoc): string[] => {
    if (s.status === 'archived') return ['archived'];
    if (s.status === 'published') { const out = [s.pausedAt ? 'paused' : 'live']; if (s.pendingRevision?.submittedAt) out.push('editPending'); else if (s.pendingRevision) out.push('draft'); return out; }
    return [s.status];
  };
  const assetFor = async (ids: string[]) => {
    const assets = await ctx.d.c.assets.find({ _id: { $in: [...new Set(ids)].map((i) => new ObjectId(i)) } }).toArray();
    const json = await assetsJson(ctx, assets);
    return new Map(json.map((a) => [a.id, a]));
  };
  const playlistNames = async (oa: OrgAuth, slides: SlideDoc[]) => {
    const pls = await ctx.d.c.playlists.find({ orgId: oa.org._id }).toArray();
    const def = oa.org.settings.defaultPlaylistId;
    return (s: SlideDoc) => {
      const names = pls.filter((p) => p.items.some((i) => (i.kind === 'slide' && i.slideId === String(s._id)) || (i.kind === 'tag' && s.tags.includes(i.tag)))).map((p) => p.name);
      return names.length === pls.length && pls.length > 1 ? 'All playlists' : names.join(', ') || '—';
    };
    void def; void slides;
  };

  const slideJson = async (oa: OrgAuth, s: SlideDoc, extras: { assets: Map<string, any>; plNames: (s: SlideDoc) => string; users?: Map<string, string> }) => {
    const tz = oa.org.timezone; const a = extras.assets.get(s.assetId);
    return {
      id: String(s._id), title: s.title, kicker: s.kicker ?? null, assetId: s.assetId, durationSec: s.durationSec ?? null, fit: s.fit, window: s.window, windowText: s.status === 'archived' && (s.window as any)?.endsAt ? `Ended ${humanDateTime((s.window as any).endsAt, tz).replace(/^\w+, /, '').replace(/ at .*/, '')}` : formatWindow(s.window as any, tz), tags: s.tags,
      status: s.status, statuses: statusesOf(s), asset: a ? { id: a.id, type: a.type, name: a.name, status: a.status, posterUrl: a.posterUrl, previewUrl: a.previewUrl, meta: a.meta, design: a.design } : null,
      playlists: extras.plNames(s), paused: !!s.pausedAt, mine: s.createdBy === oa.actor.userId, inWindowNow: s.status === 'published' && !s.pausedAt ? isInWindow(s.window as any, Date.now(), tz) : false,
      hasPendingRevision: !!s.pendingRevision, pendingSubmitted: !!s.pendingRevision?.submittedAt,
      submittedBy: extras.users?.get(s.submittedBy ?? '') ?? s.submitter?.name ?? null, submitter: s.submitter ?? null, submittedAt: (s as any).submittedAt ? new Date((s as any).submittedAt).toISOString() : null, reviewNote: s.reviewNote ?? null, createdBy: extras.users?.get(s.createdBy) ?? null, updatedAt: s.updatedAt.toISOString(), publishedAt: s.publishedAt?.toISOString() ?? null,
    };
  };
  const usersMap = async (ids: (string | null | undefined)[]) => {
    const u = await ctx.d.c.users.find({ _id: { $in: [...new Set(ids.filter(Boolean) as string[])].filter((i) => /^[a-f0-9]{24}$/.test(i)).map((i) => new ObjectId(i)) } }).toArray();
    return new Map(u.map((x) => [String(x._id), x.name]));
  };

  r.get('/slides', { preHandler: any, schema: { querystring: z.object({ status: z.enum(['all', 'live', 'pending', 'drafts', 'archived']).default('all'), q: z.string().optional(), tag: z.string().optional(), expiring: z.enum(['0', '1']).optional() }) } }, async (req) => {
    const oa = req.oa!; const { status, q, tag, expiring } = req.query;
    let all = await ctx.d.c.slides.find({ orgId: oa.org._id }).sort({ updatedAt: -1 }).toArray();
    const counts = {
      all: all.length, live: all.filter((s) => s.status === 'published').length,
      pending: all.filter((s) => s.status === 'pending' || (s.status === 'published' && s.pendingRevision?.submittedAt)).length,
      drafts: all.filter((s) => s.status === 'draft').length, archived: all.filter((s) => s.status === 'archived').length,
    };
    let list = all;
    if (status === 'live') list = all.filter((s) => s.status === 'published');
    else if (status === 'pending') list = all.filter((s) => s.status === 'pending' || (s.status === 'published' && s.pendingRevision?.submittedAt));
    else if (status === 'drafts') list = all.filter((s) => s.status === 'draft');
    else if (status === 'archived') list = all.filter((s) => s.status === 'archived');
    if (q) list = list.filter((s) => (s.title + ' ' + s.tags.join(' ') + ' ' + (s.kicker ?? '')).toLowerCase().includes(q.toLowerCase()));
    if (tag) list = list.filter((s) => s.tags.includes(tag));
    if (expiring === '1') { const now = Date.now(); list = list.filter((s) => { const e = (s.window as any)?.endsAt ? Date.parse((s.window as any).endsAt) : NaN; return s.status === 'published' && e >= now && e <= now + 7 * 86400_000; }); }
    // Sort the way the mockup does: things waiting first, then live, drafts, archived.
    const rank = (s: SlideDoc) => (s.status === 'published' && s.pendingRevision?.submittedAt ? 0 : s.status === 'pending' ? 1 : s.status === 'published' ? 2 : s.status === 'draft' ? 3 : 4);
    list = [...list].sort((a, b) => rank(a) - rank(b) || +b.updatedAt - +a.updatedAt);
    const assets = await assetFor(list.map((s) => s.assetId));
    const plNames = await playlistNames(oa, list);
    const tags = [...new Set(all.flatMap((s) => s.tags))].sort();
    void tags;
    return { counts, items: await Promise.all(list.map((s) => slideJson(oa, s, { assets, plNames }))), tags: [...new Set(all.flatMap((s) => s.tags))].sort() };
  });

  r.get('/slides/:id', { preHandler: any, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    const assetIds = [s.assetId, ...(s.pendingRevision?.assetId ? [s.pendingRevision.assetId] : [])];
    const assets = await assetFor(assetIds);
    const users = await usersMap([s.createdBy, s.submittedBy, s.pendingRevision?.submittedBy, s.reviewedBy]);
    const json = await slideJson(oa, s, { assets, plNames: await playlistNames(oa, [s]), users });
    let pending: any = null;
    if (s.pendingRevision) {
      const rev = s.pendingRevision; const live: SlideFields = { assetId: s.assetId, title: s.title, kicker: s.kicker, durationSec: s.durationSec, fit: s.fit, window: s.window, tags: s.tags };
      const names = Object.fromEntries([...assets.entries()].map(([k, v]) => [k, v.name]));
      const merged: SlideFields = { ...live, ...Object.fromEntries(Object.entries(rev).filter(([k]) => (FIELDS as string[]).includes(k))) } as SlideFields;
      pending = { ...rev, submittedAt: rev.submittedAt?.toISOString() ?? null, submittedByName: users.get(rev.submittedBy) ?? 'Someone', merged: { ...merged, windowText: formatWindow(merged.window as any, oa.org.timezone) }, asset: assets.get(merged.assetId) ?? null, changes: diffFields(live, rev, names, oa.org.timezone) };
    }
    const newSlideChanges = s.status === 'pending' ? [] : [];
    return { ...json, pendingRevision: pending, changes: pending?.changes ?? newSlideChanges, reviewedBy: users.get(s.reviewedBy ?? '') ?? null, submittedAt: s.submittedAt?.toISOString() ?? null };
  });

  const checkAsset = async (oa: OrgAuth, assetId: string) => {
    const a = await ctx.d.c.assets.findOne({ _id: toOid(assetId), orgId: oa.org._id });
    if (!a) throw bad('Choose a graphic from the library first.');
    if (a.status === 'failed') throw bad('That graphic could not be processed. Choose another or upload it again.');
    return a;
  };
  const validateWindow = (w: any) => { if (w?.startsAt && w?.endsAt && Date.parse(w.endsAt) <= Date.parse(w.startsAt)) throw bad('The end of the run window must be after it starts.'); };

  r.post('/slides', { preHandler: editor, schema: { body: SlideInput.extend({ publish: z.boolean().optional(), submit: z.boolean().optional() }) } }, async (req, reply) => {
    const oa = req.oa!; const b = req.body; await checkAsset(oa, b.assetId); validateWindow(b.window);
    const now = new Date(); const admin_ = isAdmin(oa.role);
    if (b.publish && !admin_) throw forbidden('Only an admin can publish. Use “Submit for approval”.');
    const status: SlideDoc['status'] = b.publish ? 'published' : b.submit ? 'pending' : 'draft';
    const doc: SlideDoc = { _id: new ObjectId(), orgId: oa.org._id, assetId: b.assetId, title: b.title, kicker: b.kicker ?? null, durationSec: b.durationSec ?? null, fit: b.fit, window: normWindow(b.window), tags: b.tags, status, createdBy: oa.actor.userId, createdAt: now, updatedAt: now, ...(status === 'published' ? { publishedAt: now, reviewedBy: oa.actor.userId, reviewedAt: now } : {}), ...(status === 'pending' ? { submittedBy: oa.actor.userId, submittedAt: now } : {}) };
    await ctx.d.c.slides.insertOne(doc);
    await audit(ctx, oa.org._id, oa.actor, status === 'published' ? 'slide.publish' : status === 'pending' ? 'slide.submit' : 'slide.create', { type: 'slide', id: String(doc._id), name: doc.title });
    if (status === 'pending') void notifyAdmins(oa, doc, 'New slide');
    if (status === 'published') emitHook(ctx, oa.org, 'slide.published', { title: doc.title, by: oa.actor.name, path: `/slides/${doc._id}` });
    changed(ctx, oa, 'slide');
    reply.code(201);
    return { id: String(doc._id), status };
  });

  r.patch('/slides/:id', { preHandler: editor, schema: { params: IdParam, body: SlidePatch } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide'); const b = req.body;
    if (b.assetId) await checkAsset(oa, b.assetId);
    if (b.window) { validateWindow(b.window); b.window = normWindow(b.window) as any; }
    const fields: Partial<SlideFields> = {};
    for (const k of FIELDS) if ((b as any)[k] !== undefined) (fields as any)[k] = (b as any)[k];
    if (s.status === 'archived') throw new HttpError(409, 'Restore this slide before editing it.', 'archived');
    const now = new Date();
    if (s.status === 'published' && !isAdmin(oa.role)) {
      // Edits to a live slide wait as a pending revision; the live version keeps playing.
      const prev = s.pendingRevision ?? { submittedBy: oa.actor.userId };
      await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { pendingRevision: { ...prev, ...fields, submittedAt: null, submittedBy: oa.actor.userId }, updatedAt: now } });
      await audit(ctx, oa.org._id, oa.actor, 'slide.editDraft', { type: 'slide', id: String(s._id), name: s.title }, fields);
    } else {
      if (!isAdmin(oa.role) && s.status === 'pending') throw new HttpError(409, 'This slide is waiting for approval. You can edit it again once it has been reviewed.', 'locked');
      if (!isAdmin(oa.role) && s.createdBy !== oa.actor.userId && s.status === 'draft') throw forbidden('You can only edit your own drafts.');
      await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { ...fields, updatedAt: now }, ...(isAdmin(oa.role) && s.status === 'published' ? { $unset: { pendingRevision: '' } } : {}) } as any);
      await audit(ctx, oa.org._id, oa.actor, 'slide.update', { type: 'slide', id: String(s._id), name: s.title }, fields);
    }
    changed(ctx, oa, 'slide');
    return { ok: true };
  });

  async function notifyAdmins(oa: OrgAuth, s: SlideDoc, what: string) {
    const ms = await ctx.d.c.memberships.find({ orgId: oa.org._id, role: { $in: ['owner', 'admin'] } }).toArray();
    const us = await ctx.d.c.users.find({ _id: { $in: ms.map((m) => m.userId) } }).toArray();
    const title = s.pendingRevision?.title ?? s.title;
    emitHook(ctx, oa.org, 'slide.submitted', { title, by: oa.actor.name, path: `/slides/${s._id}` });
    await ctx.mail.send(us.map((u) => u.email), `${oa.actor.name} submitted “${title}” for approval`, { preheader: `${what}: “${title}” is waiting for your approval.`, heading: 'A slide needs your approval', paragraphs: [`{b}${oa.actor.name}{/b} submitted a slide for review.`], details: [{ label: 'Slide', value: title }, { label: 'Type', value: what }, { label: 'Submitted by', value: oa.actor.name }], button: { label: 'Review the slide', url: `${ctx.cfg.PUBLIC_URL}/slides/${s._id}` } });
  }

  r.post('/slides/:id/submit', { preHandler: editor, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide'); const now = new Date();
    if (s.status === 'draft') {
      await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'pending', submittedBy: oa.actor.userId, submittedAt: now, updatedAt: now, reviewNote: null } });
      await checkAsset(oa, s.assetId);
      void notifyAdmins(oa, { ...s, status: 'pending' }, 'New slide');
    } else if (s.status === 'published' && s.pendingRevision) {
      await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { 'pendingRevision.submittedAt': now, 'pendingRevision.submittedBy': oa.actor.userId, updatedAt: now } });
      void notifyAdmins(oa, s, 'Edit to a live slide');
    } else throw new HttpError(409, 'There is nothing to submit on this slide.', 'nothing');
    await audit(ctx, oa.org._id, oa.actor, 'slide.submit', { type: 'slide', id: String(s._id), name: s.title });
    changed(ctx, oa, 'slide', false);
    return { ok: true };
  });

  const applyApproval = async (oa: OrgAuth, s: SlideDoc) => {
    const now = new Date();
    if (s.pendingRevision && s.status === 'published') {
      const rev = s.pendingRevision; const set: any = { reviewedBy: oa.actor.userId, reviewedAt: now, updatedAt: now, reviewNote: null };
      for (const k of FIELDS) if ((rev as any)[k] !== undefined) set[k] = (rev as any)[k];
      await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: set, $unset: { pendingRevision: '' } });
    } else await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'published', publishedAt: now, reviewedBy: oa.actor.userId, reviewedAt: now, updatedAt: now, reviewNote: null } });
  };
  const tellSubmitter = async (oa: OrgAuth, id: string | null | undefined, subject: string, body: EmailContent, outsider?: string | null) => {
    // Someone who sent the slide in through the public link has no account, only an email address.
    if (!id) { if (outsider) await ctx.mail.send(outsider, subject, { ...body, button: undefined }); return; } const u = await ctx.d.c.users.findOne({ _id: toOid(id) }); if (u && String(u._id) !== oa.actor.userId) await ctx.mail.send(u.email, subject, body);
  };

  r.post('/slides/:id/approve', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    if (!(s.status === 'pending' || s.pendingRevision?.submittedAt)) throw new HttpError(409, 'Nothing is waiting for approval on this slide.', 'nothing');
    const by = s.pendingRevision?.submittedBy ?? s.submittedBy;
    await applyApproval(oa, s);
    await audit(ctx, oa.org._id, oa.actor, 'slide.approve', { type: 'slide', id: String(s._id), name: s.title });
    emitHook(ctx, oa.org, 'slide.approved', { title: s.pendingRevision?.title ?? s.title, by: oa.actor.name, path: `/slides/${s._id}` });
    await tellSubmitter(oa, by, `“${s.pendingRevision?.title ?? s.title}” was approved`, { preheader: 'It is live.', heading: 'Your slide was approved', paragraphs: [`{b}${oa.actor.name}{/b} approved your ${s.pendingRevision ? 'changes to' : 'slide'} {b}“${s.pendingRevision?.title ?? s.title}”{/b}. It is live.`], button: { label: 'View the slide', url: `${ctx.cfg.PUBLIC_URL}/slides/${s._id}` } }, s.submitter?.email);
    changed(ctx, oa, 'slide');
    return { ok: true };
  });
  r.post('/slides/:id/reject', { preHandler: admin, schema: { params: IdParam, body: z.object({ note: z.string().trim().min(1, 'Add a note so they know what to change.').max(1000) }) } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide'); const now = new Date();
    if (!(s.status === 'pending' || s.pendingRevision?.submittedAt)) throw new HttpError(409, 'Nothing is waiting for approval on this slide.', 'nothing');
    const by = s.pendingRevision?.submittedBy ?? s.submittedBy;
    if (s.status === 'pending') await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'draft', reviewNote: req.body.note, reviewedBy: oa.actor.userId, reviewedAt: now, updatedAt: now } });
    else await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { reviewNote: req.body.note, reviewedBy: oa.actor.userId, reviewedAt: now, updatedAt: now }, $unset: { pendingRevision: '' } });
    await audit(ctx, oa.org._id, oa.actor, 'slide.reject', { type: 'slide', id: String(s._id), name: s.title }, { note: req.body.note });
    emitHook(ctx, oa.org, 'slide.rejected', { title: s.title, by: oa.actor.name, note: req.body.note, path: `/slides/${s._id}` });
    await tellSubmitter(oa, by, `“${s.title}” needs changes`, { preheader: `${oa.actor.name} sent back “${s.title}”.`, heading: 'Changes requested', paragraphs: [`{b}${oa.actor.name}{/b} sent back {b}“${s.title}”{/b} with a note:`], quote: { label: `Note from ${oa.actor.name}`, text: req.body.note }, button: { label: 'Open the slide', url: `${ctx.cfg.PUBLIC_URL}/slides/${s._id}` } }, s.submitter?.email);
    changed(ctx, oa, 'slide');
    return { ok: true };
  });
  r.post('/slides/:id/publish', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    if (s.status === 'published') { if (s.pendingRevision) { await applyApproval(oa, s); } else throw new HttpError(409, 'This slide is already published.', 'nothing'); }
    else { await checkAsset(oa, s.assetId); await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'published', publishedAt: new Date(), reviewedBy: oa.actor.userId, reviewedAt: new Date(), updatedAt: new Date() }, $unset: { archivedAt: '' } }); }
    await audit(ctx, oa.org._id, oa.actor, 'slide.publish', { type: 'slide', id: String(s._id), name: s.title });
    emitHook(ctx, oa.org, 'slide.published', { title: s.title, by: oa.actor.name, path: `/slides/${s._id}` });
    changed(ctx, oa, 'slide');
    return { ok: true };
  });
  r.post('/slides/:id/archive', { preHandler: editor, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    if (!isAdmin(oa.role) && s.createdBy !== oa.actor.userId) throw forbidden('Editors can take down their own slides. Ask an admin to archive this one.');
    await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'archived', archivedAt: new Date(), updatedAt: new Date() }, $unset: { pendingRevision: '', pausedAt: '', pausedBy: '' } });
    await audit(ctx, oa.org._id, oa.actor, 'slide.archive', { type: 'slide', id: String(s._id), name: s.title });
    changed(ctx, oa, 'slide');
    return { ok: true };
  });
  // Pause keeps a published slide approved and in its playlists but stops it playing; resume puts it back. Like archive,
  // editors can do this to their own slides and admins to any.
  const setPaused = (pause: boolean) => async (req: any) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    if (s.status !== 'published') throw new HttpError(409, 'Only a published slide can be paused.', 'not_published');
    if (!isAdmin(oa.role) && s.createdBy !== oa.actor.userId) throw forbidden(`Editors can ${pause ? 'pause' : 'resume'} their own slides. Ask an admin to ${pause ? 'pause' : 'resume'} this one.`);
    if (pause === !!s.pausedAt) return { ok: true };
    const now = new Date();
    await ctx.d.c.slides.updateOne({ _id: s._id }, pause ? { $set: { pausedAt: now, pausedBy: oa.actor.userId, updatedAt: now } } : { $set: { updatedAt: now }, $unset: { pausedAt: '', pausedBy: '' } });
    await audit(ctx, oa.org._id, oa.actor, pause ? 'slide.pause' : 'slide.resume', { type: 'slide', id: String(s._id), name: s.title });
    changed(ctx, oa, 'slide');
    return { ok: true };
  };
  r.post('/slides/:id/pause', { preHandler: editor, schema: { params: IdParam } }, setPaused(true));
  r.post('/slides/:id/resume', { preHandler: editor, schema: { params: IdParam } }, setPaused(false));
  r.post('/slides/:id/restore', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'draft', updatedAt: new Date() }, $unset: { archivedAt: '' } });
    await audit(ctx, oa.org._id, oa.actor, 'slide.restore', { type: 'slide', id: String(s._id), name: s.title });
    changed(ctx, oa, 'slide');
    return { ok: true };
  });
  r.delete('/slides/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.slides, req.params.id, oa, 'That slide');
    if (s.status !== 'draft' && s.status !== 'archived') throw new HttpError(409, 'Archive this slide before deleting it.', 'in_use');
    await ctx.d.c.slides.deleteOne({ _id: s._id });
    await ctx.d.c.playlists.updateMany({ orgId: oa.org._id }, { $pull: { items: { kind: 'slide', slideId: String(s._id) } } } as any);
    await audit(ctx, oa.org._id, oa.actor, 'slide.delete', { type: 'slide', id: String(s._id), name: s.title });
    changed(ctx, oa, 'slide');
    return { ok: true };
  });

  // Bulk: tag, archive, extend, expire, publish. Anything that changes what is live is admin-only.
  r.post('/slides/bulk', { preHandler: editor, schema: { body: z.object({ ids: z.array(z.string()).min(1).max(200), action: z.enum(['tag', 'untag', 'archive', 'extend', 'expire', 'publish', 'pause', 'resume']), tags: z.array(z.string().trim().min(1).max(40)).optional(), extendDays: z.number().int().min(1).max(3650).optional() }) } }, async (req) => {
    const oa = req.oa!; const b = req.body; const slides = await ctx.d.c.slides.find({ _id: { $in: b.ids.map((i) => toOid(i)) }, orgId: oa.org._id }).toArray();
    if (!slides.length) throw notFound('Those slides');
    if (!['archive', 'pause', 'resume'].includes(b.action) && !isAdmin(oa.role)) throw forbidden('Only an admin can change what is live. Editors can pause, resume or archive their own slides.');
    let n = 0; const now = new Date();
    for (const s of slides) {
      if (b.action === 'archive') { if (!isAdmin(oa.role) && s.createdBy !== oa.actor.userId) continue; await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'archived', archivedAt: now, updatedAt: now }, $unset: { pausedAt: '', pausedBy: '' } }); }
      else if (b.action === 'tag') await ctx.d.c.slides.updateOne({ _id: s._id }, { $addToSet: { tags: { $each: b.tags ?? [] } }, $set: { updatedAt: now } });
      else if (b.action === 'untag') await ctx.d.c.slides.updateOne({ _id: s._id }, { $pull: { tags: { $in: b.tags ?? [] } }, $set: { updatedAt: now } } as any);
      else if (b.action === 'extend') {
        const w: any = { ...(s.window as any) }; const base = w.endsAt ? new Date(w.endsAt) : now;
        w.endsAt = new Date(Math.max(base.getTime(), now.getTime()) + (b.extendDays ?? 7) * 86400_000).toISOString();
        await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { window: w, updatedAt: now } });
      } else if (b.action === 'expire') { const w: any = { ...(s.window as any), endsAt: now.toISOString() }; await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { window: w, updatedAt: now } }); }
      else if (b.action === 'pause' || b.action === 'resume') { if (!isAdmin(oa.role) && s.createdBy !== oa.actor.userId) continue; if (b.action === 'pause') { if (s.status !== 'published') continue; await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { pausedAt: now, pausedBy: oa.actor.userId, updatedAt: now } }); } else await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { updatedAt: now }, $unset: { pausedAt: '', pausedBy: '' } }); }
      else if (b.action === 'publish') { if (s.status === 'archived') continue; await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'published', publishedAt: now, reviewedBy: oa.actor.userId, reviewedAt: now, updatedAt: now } }); }
      n++;
      await audit(ctx, oa.org._id, oa.actor, `slide.bulk.${b.action}`, { type: 'slide', id: String(s._id), name: s.title });
    }
    changed(ctx, oa, 'slide');
    return { ok: true, updated: n };
  });

  // Calendar view: which announcements run when.
  r.get('/slides/calendar', { preHandler: any, schema: { querystring: z.object({ from: z.string(), to: z.string() }) } }, async (req) => {
    const oa = req.oa!; const from = Date.parse(req.query.from); const to = Date.parse(req.query.to);
    const slides = await ctx.d.c.slides.find({ orgId: oa.org._id, status: 'published' }).toArray();
    return slides.map((s) => { const w: any = s.window ?? {}; return { id: String(s._id), title: s.title, paused: !!s.pausedAt, startsAt: w.startsAt ?? null, endsAt: w.endsAt ?? null, daysOfWeek: w.daysOfWeek ?? null, timeOfDay: w.timeOfDay ?? null }; })
      .filter((s) => (!s.endsAt || Date.parse(s.endsAt) >= from) && (!s.startsAt || Date.parse(s.startsAt) <= to));
  });
  void SlideWindow; void blobUrl; void ({} as AssetDoc);
}
