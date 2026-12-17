import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { PlaylistInput, playlistSlidesAt, type CompilerSlide } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import { HttpError, bad, guard } from '../../http.js';
import { ser } from '../../db.js';
import { audit } from '../../audit.js';
import { IdParam, changed, getOwned, toOid, blobUrl } from './util.js';

export async function playlistRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const admin = guard(app, ctx, 'admin');

  const validate = async (orgId: ObjectId, items: z.infer<typeof PlaylistInput>['items']) => {
    const ids = items.filter((i) => i.kind === 'slide').map((i: any) => i.slideId);
    if (ids.length && (await ctx.d.c.slides.countDocuments({ _id: { $in: ids.map((i: string) => toOid(i)) }, orgId })) !== new Set(ids).size) throw bad('One of those slides no longer exists.');
  };
  const slideLite = async (orgId: ObjectId, ids: string[]) => {
    const slides = await ctx.d.c.slides.find({ _id: { $in: ids.map((i) => toOid(i)) } }).toArray();
    const assets = await ctx.d.c.assets.find({ _id: { $in: slides.map((s) => toOid(s.assetId)) }, orgId }).toArray();
    const rends = await ctx.d.c.renditions.find({ assetId: { $in: assets.map((a) => a._id) }, kind: { $in: ['poster', 'snapshot', 'playback'] } }).toArray();
    return new Map(slides.map((s) => {
      const a = assets.find((x) => String(x._id) === s.assetId); const rs = rends.filter((x) => String(x.assetId) === s.assetId);
      const poster = rs.find((x) => x.kind === 'poster') ?? rs.find((x) => x.kind === 'snapshot' || (x.kind === 'playback' && a?.type === 'image'));
      return [String(s._id), { id: String(s._id), title: s.title, status: s.status, kicker: s.kicker ?? null, tags: s.tags, posterUrl: poster ? blobUrl(ctx, poster.sha256) : null, assetType: a?.type ?? null, durationSec: s.durationSec ?? (a?.meta.durationSec ? Math.ceil(a.meta.durationSec) : null) }];
    }));
  };

  r.get('/playlists', { preHandler: any }, async (req) => {
    const oa = req.oa!; const pls = await ctx.d.c.playlists.find({ orgId: oa.org._id }).sort({ name: 1 }).toArray();
    const slides = await ctx.d.c.slides.find({ orgId: oa.org._id, status: 'published', pausedAt: null }).toArray();
    const screens = await ctx.d.c.screens.find({ orgId: oa.org._id }).toArray();
    return pls.map((p) => {
      const matched = new Set<string>();
      for (const i of p.items) { if (i.kind === 'slide') { if (slides.some((s) => String(s._id) === i.slideId)) matched.add(i.slideId); } else slides.filter((s) => s.tags.includes(i.tag)).forEach((s) => matched.add(String(s._id))); }
      return { ...(ser(p) as object), isOrgDefault: oa.org.settings.defaultPlaylistId === String(p._id), liveSlideCount: matched.size, screens: screens.filter((s) => s.defaultPlaylistId === String(p._id)).map((s) => s.name) };
    });
  });
  r.get('/playlists/:id', { preHandler: any, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const p = await getOwned(ctx.d.c.playlists, req.params.id, oa, 'That playlist');
    const lite = await slideLite(oa.org._id, p.items.filter((i) => i.kind === 'slide').map((i: any) => i.slideId));
    return { ...(ser(p) as object), isOrgDefault: oa.org.settings.defaultPlaylistId === String(p._id), slides: Object.fromEntries(lite) };
  });
  r.post('/playlists', { preHandler: admin, schema: { body: PlaylistInput } }, async (req, reply) => {
    const oa = req.oa!; await validate(oa.org._id, req.body.items); const now = new Date();
    const doc = { _id: new ObjectId(), orgId: oa.org._id, name: req.body.name, items: req.body.items, order: req.body.order, createdAt: now, updatedAt: now };
    await ctx.d.c.playlists.insertOne(doc);
    if (req.body.isOrgDefault) await ctx.d.c.orgs.updateOne({ _id: oa.org._id }, { $set: { 'settings.defaultPlaylistId': String(doc._id) } });
    await audit(ctx, oa.org._id, oa.actor, 'playlist.create', { type: 'playlist', id: String(doc._id), name: doc.name });
    changed(ctx, oa, 'playlist');
    reply.code(201); return ser(doc);
  });
  r.put('/playlists/:id', { preHandler: admin, schema: { params: IdParam, body: PlaylistInput.partial() } }, async (req) => {
    const oa = req.oa!; const p = await getOwned(ctx.d.c.playlists, req.params.id, oa, 'That playlist'); const b = req.body;
    if (b.items) await validate(oa.org._id, b.items);
    const set: any = { updatedAt: new Date() }; if (b.name) set.name = b.name; if (b.items) set.items = b.items; if (b.order) set.order = b.order;
    await ctx.d.c.playlists.updateOne({ _id: p._id }, { $set: set });
    if (b.isOrgDefault === true) await ctx.d.c.orgs.updateOne({ _id: oa.org._id }, { $set: { 'settings.defaultPlaylistId': String(p._id) } });
    if (b.isOrgDefault === false && oa.org.settings.defaultPlaylistId === String(p._id)) await ctx.d.c.orgs.updateOne({ _id: oa.org._id }, { $set: { 'settings.defaultPlaylistId': null } });
    await audit(ctx, oa.org._id, oa.actor, 'playlist.update', { type: 'playlist', id: String(p._id), name: p.name });
    changed(ctx, oa, 'playlist');
    return ser(await ctx.d.c.playlists.findOne({ _id: p._id }));
  });
  r.delete('/playlists/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const p = await getOwned(ctx.d.c.playlists, req.params.id, oa, 'That playlist'); const id = String(p._id);
    const inSchedule = await ctx.d.c.schedules.find({ orgId: oa.org._id, $or: [{ 'weeklyBlocks.playlistId': id }, { 'oneTimeBlocks.playlistId': id }] }).toArray();
    const onScreens = await ctx.d.c.screens.find({ orgId: oa.org._id, defaultPlaylistId: id }).toArray();
    if (inSchedule.length || onScreens.length || oa.org.settings.defaultPlaylistId === id) throw new HttpError(409, 'This playlist is still used by a schedule or as a default. Change those first.', 'in_use');
    await ctx.d.c.playlists.deleteOne({ _id: p._id });
    await audit(ctx, oa.org._id, oa.actor, 'playlist.delete', { type: 'playlist', id, name: p.name });
    changed(ctx, oa, 'playlist');
    return { ok: true };
  });

  // What would play at time X? Powers the time-travel scrubber.
  r.get('/playlists/:id/preview', { preHandler: any, schema: { params: IdParam, querystring: z.object({ at: z.string().optional(), tz: z.string().optional() }) } }, async (req) => {
    const oa = req.oa!; const p = await getOwned(ctx.d.c.playlists, req.params.id, oa, 'That playlist');
    const at = req.query.at ? Date.parse(req.query.at) : Date.now();
    if (isNaN(at)) throw bad('That time is not valid.');
    const slideDocs = await ctx.d.c.slides.find({ orgId: oa.org._id, status: { $in: ['published'] }, pausedAt: null }).toArray();
    const assets = await ctx.d.c.assets.find({ _id: { $in: slideDocs.map((s) => toOid(s.assetId)) } }).toArray();
    const slides: CompilerSlide[] = slideDocs.map((s) => { const a = assets.find((x) => String(x._id) === s.assetId); return { id: String(s._id), title: s.title, status: 'published', tags: s.tags, window: s.window as any, durationSec: s.durationSec ?? (a?.meta.durationSec ? Math.ceil(a.meta.durationSec) : oa.org.settings.defaultSlideDurationSec), fit: s.fit, kind: a?.type ?? 'image', rendition: null, assetId: s.assetId }; });
    const tz = req.query.tz || oa.org.timezone;
    const out = playlistSlidesAt({ id: String(p._id), name: p.name, items: p.items, order: p.order }, slides, at, tz, '');
    const lite = await slideLite(oa.org._id, out.map((s) => s.id));
    return { at: new Date(at).toISOString(), timezone: tz, totalSec: out.reduce((n, s) => n + s.durationSec, 0), slides: out.map((s) => ({ ...lite.get(s.id), durationSec: s.durationSec })) };
  });
}
