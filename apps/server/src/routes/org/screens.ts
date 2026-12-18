import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { ScreenInput, segmentAt, entryAt, relativeTime } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import type { LocationDoc, ScreenDoc } from '../../db.js';
import { bad, canSee, forbidden, guard, notFound, HttpError } from '../../http.js';
import { ser } from '../../db.js';
import { audit } from '../../audit.js';
import { normalizeCode, formatCode } from '../../security.js';
import { IdParam, changed, getOwned, toOid } from './util.js';
import { assetJson } from './assets.js';

const ONLINE_MS = 90_000;

const PLAYER_NAMES: Record<string, string> = { macos: 'Mac player', androidtv: 'Android TV player', browser: 'Browser player' };

export async function screenJson(ctx: Ctx, s: ScreenDoc, opts: { locations?: LocationDoc[]; now?: Date } = {}) {
  const now = opts.now ?? new Date();
  const loc = opts.locations?.find((l) => String(l._id) === s.locationId);
  const online = !!s.lastSeen && now.getTime() - s.lastSeen.getTime() < ONLINE_MS;
  const status = !s.deviceId ? 'unpaired' : online ? 'online' : 'offline';
  const device = s.deviceId ? await ctx.d.c.devices.findOne({ _id: new ObjectId(s.deviceId) }) : null;
  const compiled = await ctx.d.c.compiled.findOne({ screenId: String(s._id) });
  let nowPlaying: string | null = null; let playlist: string | null = null; let level: string | null = null; let live = false;
  if (compiled) {
    const seg = segmentAt(compiled.timeline, now);
    if (seg) {
      playlist = seg.playlistName ?? null; level = seg.level;
      const e = entryAt(seg, now);
      nowPlaying = e?.entry.title ?? null;
      live = !!seg.streamTakeover;
    }
  }
  const clientLabel = device ? `${PLAYER_NAMES[device.platform] ?? device.platform}${device.agentVersion ? ` ${device.agentVersion}` : ''}` : null;
  return {
    id: String(s._id), name: s.name, locationId: s.locationId ?? null, locationName: loc?.name ?? null, groupIds: s.groupIds, resolution: s.resolution, frameRate: s.frameRate, audioEnabled: s.audioEnabled,
    defaultPlaylistId: s.defaultPlaylistId ?? null, status, lastSeen: s.lastSeen?.toISOString() ?? null, lastSeenText: status === 'unpaired' ? '—' : relativeTime(s.lastSeen, now.getTime()),
    client: clientLabel, ndiName: `CHURCHSCREENS (${s.name})`, nowPlaying: status === 'online' ? nowPlaying : null, scheduledNow: nowPlaying, playlist, level, streamTakeover: live,
    health: device?.lastHeartbeat ?? null, cache: device?.cache ?? null, deviceId: s.deviceId ?? null, capabilities: device?.capabilities ?? [],
  };
}

export async function screenRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const admin = guard(app, ctx, 'admin');

  r.get('/screens', { preHandler: any }, async (req) => {
    const oa = req.oa!;
    const [screens, locations] = await Promise.all([ctx.d.c.screens.find({ orgId: oa.org._id }).sort({ name: 1 }).toArray(), ctx.d.c.locations.find({ orgId: oa.org._id }).toArray()]);
    return Promise.all(screens.filter((s) => canSee(oa, s.locationId) || !oa.locationIds).map((s) => screenJson(ctx, s, { locations })));
  });
  r.get('/screens/:id', { preHandler: any, schema: { params: IdParam } }, async (req) => {
    const s = await getOwned(ctx.d.c.screens, req.params.id, req.oa!, 'That screen');
    if (!canSee(req.oa!, s.locationId)) throw forbidden();
    return screenJson(ctx, s, { locations: await ctx.d.c.locations.find({ orgId: req.oa!.org._id }).toArray() });
  });

  const checkRefs = async (oa: any, b: { locationId?: string | null; groupIds?: string[]; defaultPlaylistId?: string | null }) => {
    if (b.locationId && !(await ctx.d.c.locations.findOne({ _id: toOid(b.locationId), orgId: oa.org._id }))) throw bad('That location does not exist.');
    if (b.groupIds?.length && (await ctx.d.c.screenGroups.countDocuments({ _id: { $in: b.groupIds.map((i) => toOid(i)) }, orgId: oa.org._id })) !== b.groupIds.length) throw bad('One of those groups does not exist.');
    if (b.defaultPlaylistId && !(await ctx.d.c.playlists.findOne({ _id: toOid(b.defaultPlaylistId), orgId: oa.org._id }))) throw bad('That playlist does not exist.');
  };

  r.post('/screens', { preHandler: admin, schema: { body: ScreenInput } }, async (req) => {
    const oa = req.oa!; const b = req.body; await checkRefs(oa, b);
    if (!ctx.cfg.SELF_HOSTED && oa.org.quotas?.screens != null && (await ctx.d.c.screens.countDocuments({ orgId: oa.org._id })) >= oa.org.quotas.screens) throw new HttpError(402, 'This organization has reached its screen limit.', 'quota');
    const doc: ScreenDoc = { _id: new ObjectId(), orgId: oa.org._id, name: b.name, locationId: b.locationId ?? null, groupIds: b.groupIds, resolution: b.resolution, frameRate: b.frameRate, audioEnabled: b.audioEnabled, defaultPlaylistId: b.defaultPlaylistId ?? null, deviceId: null, lastSeen: null, status: 'unpaired', createdAt: new Date() };
    await ctx.d.c.screens.insertOne(doc);
    await audit(ctx, oa.org._id, oa.actor, 'screen.create', { type: 'screen', id: String(doc._id), name: doc.name });
    changed(ctx, oa, 'screen');
    return screenJson(ctx, doc);
  });
  r.patch('/screens/:id', { preHandler: admin, schema: { params: IdParam, body: ScreenInput.partial() } }, async (req) => {
    const oa = req.oa!; const b = req.body; await checkRefs(oa, b);
    const s = await getOwned(ctx.d.c.screens, req.params.id, oa, 'That screen');
    const set: any = {};
    for (const k of ['name', 'locationId', 'groupIds', 'resolution', 'frameRate', 'audioEnabled', 'defaultPlaylistId'] as const) if (b[k] !== undefined) set[k] = b[k];
    await ctx.d.c.screens.updateOne({ _id: s._id }, { $set: set });
    await audit(ctx, oa.org._id, oa.actor, 'screen.update', { type: 'screen', id: String(s._id), name: s.name }, b);
    changed(ctx, oa, 'screen');
    return screenJson(ctx, (await ctx.d.c.screens.findOne({ _id: s._id }))!);
  });
  r.delete('/screens/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.screens, req.params.id, oa, 'That screen');
    await ctx.d.c.devices.updateMany({ screenId: String(s._id) }, { $set: { revokedAt: new Date() } });
    await ctx.d.c.screens.deleteOne({ _id: s._id });
    await ctx.d.c.compiled.deleteOne({ screenId: String(s._id) });
    await ctx.d.c.schedules.deleteMany({ orgId: oa.org._id, targetType: 'screen', targetId: String(s._id) });
    await audit(ctx, oa.org._id, oa.actor, 'screen.delete', { type: 'screen', id: String(s._id), name: s.name });
    void ctx.events.publish({ type: 'device.revoked', orgId: String(oa.org._id), screenId: String(s._id) });
    changed(ctx, oa, 'screen', false);
    return { ok: true };
  });
  r.post('/screens/:id/revoke', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.screens, req.params.id, oa, 'That screen');
    await ctx.d.c.devices.updateMany({ screenId: String(s._id) }, { $set: { revokedAt: new Date() } });
    await ctx.d.c.screens.updateOne({ _id: s._id }, { $set: { deviceId: null, status: 'unpaired', lastSeen: null } });
    await audit(ctx, oa.org._id, oa.actor, 'screen.unpair', { type: 'screen', id: String(s._id), name: s.name });
    void ctx.events.publish({ type: 'device.revoked', orgId: String(oa.org._id), screenId: String(s._id) });
    changed(ctx, oa, 'screen', false);
    return { ok: true };
  });

  // --- Pairing: an admin claims the code the TV (or Mac menu bar) is showing ---
  r.post('/screens/pair', { preHandler: admin, config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: z.object({ code: z.string().min(4), screenId: z.string().optional(), screen: ScreenInput.partial().extend({ name: z.string().trim().min(1).max(80) }).optional() }) } }, async (req) => {
    const oa = req.oa!;
    const pc = await ctx.d.c.pairingCodes.findOne({ code: normalizeCode(req.body.code), expiresAt: { $gt: new Date() }, claimed: null });
    if (!pc) throw new HttpError(404, 'That code was not found or has expired. Codes last 15 minutes; check the screen for a fresh one.', 'bad_code');
    let screen: ScreenDoc;
    if (req.body.screenId) {
      screen = await getOwned(ctx.d.c.screens, req.body.screenId, oa, 'That screen');
    } else {
      const b = ScreenInput.parse({ resolution: undefined, ...(req.body.screen ?? {}), name: req.body.screen?.name ?? `Screen ${formatCode(pc.code)}` });
      await checkRefs(oa, b);
      screen = { _id: new ObjectId(), orgId: oa.org._id, name: b.name, locationId: b.locationId ?? null, groupIds: b.groupIds, resolution: b.resolution, frameRate: b.frameRate, audioEnabled: b.audioEnabled, defaultPlaylistId: b.defaultPlaylistId ?? null, deviceId: null, lastSeen: null, status: 'unpaired', createdAt: new Date() };
      await ctx.d.c.screens.insertOne(screen);
    }
    if (screen.deviceId) await ctx.d.c.devices.updateMany({ screenId: String(screen._id) }, { $set: { revokedAt: new Date() } });
    const { randomToken, hashToken } = await import('../../security.js');
    const token = `csdev_${randomToken(32)}`;
    const device = { _id: new ObjectId(), orgId: oa.org._id, screenId: String(screen._id), platform: pc.platform, model: pc.model, agentVersion: pc.agentVersion, capabilities: pc.capabilities, tokenHash: hashToken(token), pairedAt: new Date(), lastHeartbeat: null, lastHeartbeatAt: null, cache: null };
    await ctx.d.c.devices.insertOne(device as any);
    await ctx.d.c.screens.updateOne({ _id: screen._id }, { $set: { deviceId: String(device._id), status: 'offline', lastSeen: null } });
    await ctx.d.c.pairingCodes.updateOne({ _id: pc._id }, { $set: { claimed: { token, screenId: String(screen._id), deviceId: String(device._id), orgId: String(oa.org._id) } } });
    await audit(ctx, oa.org._id, oa.actor, 'screen.pair', { type: 'screen', id: String(screen._id), name: screen.name }, { platform: pc.platform, model: pc.model });
    await ctx.timelines.compileScreen((await ctx.d.c.screens.findOne({ _id: screen._id }))!);
    changed(ctx, oa, 'screen', false);
    return screenJson(ctx, (await ctx.d.c.screens.findOne({ _id: screen._id }))!);
  });
  r.get('/screens/pairing/preview', { preHandler: admin, schema: { querystring: z.object({ code: z.string() }) } }, async (req) => {
    const pc = await ctx.d.c.pairingCodes.findOne({ code: normalizeCode(req.query.code), expiresAt: { $gt: new Date() }, claimed: null });
    if (!pc) throw new HttpError(404, 'That code was not found or has expired.', 'bad_code');
    return { platform: pc.platform, model: pc.model, agentVersion: pc.agentVersion };
  });

  r.post('/screens/:id/commands', { preHandler: admin, schema: { params: IdParam, body: z.object({ command: z.enum(['reload', 'reboot', 'identify']) }) } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.screens, req.params.id, oa, 'That screen');
    if (!s.deviceId) throw bad('This screen is not paired yet.');
    const doc = { _id: new ObjectId(), orgId: oa.org._id, screenId: String(s._id), command: req.body.command, createdAt: new Date() };
    await ctx.d.c.commands.insertOne(doc as any);
    await ctx.events.publish({ type: 'command', orgId: String(oa.org._id), screenId: String(s._id), commandId: String(doc._id), command: req.body.command });
    await audit(ctx, oa.org._id, oa.actor, `screen.${req.body.command}`, { type: 'screen', id: String(s._id), name: s.name });
    return { ok: true, id: String(doc._id) };
  });

  // Preview: what this screen would show at `at`, with the media a browser needs to draw it.
  r.get('/screens/:id/preview', { preHandler: any, schema: { params: IdParam, querystring: z.object({ at: z.string().optional() }) } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.screens, req.params.id, oa, 'That screen');
    if (!canSee(oa, s.locationId)) throw forbidden();
    const at = req.query.at ? Date.parse(req.query.at) : Date.now();
    if (isNaN(at)) throw bad('That time is not valid.');
    const compiled = await ctx.timelines.getCompiled(s);
    const segs = compiled.timeline.segments as any[];
    const seg = segmentAt(compiled.timeline, at);
    const horizonEnd = segs.length ? segs[segs.length - 1].to : null;
    let segment: any = null;
    if (seg) {
      const ids = [...new Set(seg.sequence.map((e) => e.slideId))];
      const slides = await ctx.d.c.slides.find({ _id: { $in: ids.map((i) => toOid(i)) }, orgId: oa.org._id }).toArray();
      const assets = await ctx.d.c.assets.find({ _id: { $in: slides.map((x) => toOid(x.assetId)) } }).toArray();
      const rends = await ctx.d.c.renditions.find({ assetId: { $in: assets.map((x) => x._id) } }).toArray();
      let t = 0;
      segment = {
        from: seg.from, to: seg.to, level: seg.level, blockName: (seg as any).blockName ?? null, playlistName: seg.playlistName ?? null, loopSec: seg.loopSec, streamTakeover: seg.streamTakeover ?? null,
        sequence: seg.sequence.map((e) => {
          const sl = slides.find((x) => String(x._id) === e.slideId); const a = assets.find((x) => String(x._id) === sl?.assetId);
          const j = a ? assetJson(ctx, a, rends.filter((r) => String(r.assetId) === String(a._id))) : null;
          const out = { slideId: e.slideId, title: e.title, durationSec: e.durationSec, startSec: t, fit: sl?.fit ?? 'cover', kind: a?.type ?? 'image', mediaUrl: j?.previewUrl ?? null, posterUrl: j?.posterUrl ?? null };
          t += e.durationSec; return out;
        }),
      };
    }
    // The answer holds until `validUntil` (the end of this segment, or the start of the next one when nothing is scheduled).
    const nextStart = segs.map((g) => Date.parse(g.from)).filter((f) => f > at).sort((x, y) => x - y)[0];
    const validUntil = seg ? seg.to : new Date(nextStart ?? (horizonEnd ? Date.parse(horizonEnd) : at + 3600_000)).toISOString();
    return { screen: { id: String(s._id), name: s.name, resolution: s.resolution, frameRate: s.frameRate, audioEnabled: s.audioEnabled }, at: new Date(at).toISOString(), timezone: compiled.timeline.timezone, horizonEnd, validFrom: seg ? seg.from : new Date(at).toISOString(), validUntil, segment };
  });
  r.get('/screens/:id/timeline', { preHandler: any, schema: { params: IdParam, querystring: z.object({ from: z.string().optional(), to: z.string().optional() }) } }, async (req) => {
    const s = await getOwned(ctx.d.c.screens, req.params.id, req.oa!, 'That screen');
    if (!canSee(req.oa!, s.locationId)) throw forbidden();
    const compiled = await ctx.timelines.getCompiled(s);
    const from = req.query.from ? Date.parse(req.query.from) : Date.now() - 3600_000; const to = req.query.to ? Date.parse(req.query.to) : from + 7 * 86400_000;
    const segments = (compiled.timeline.segments as any[]).filter((g) => Date.parse(g.to) > from && Date.parse(g.from) < to).map((g) => ({ ...g, sequence: g.sequence.map((e: any) => ({ slideId: e.slideId, title: e.title, durationSec: e.durationSec })) }));
    return { timezone: compiled.timeline.timezone, from: new Date(from).toISOString(), to: new Date(to).toISOString(), segments, etag: compiled.etag };
  });
  r.get('/screens/:id/logs', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const s = await getOwned(ctx.d.c.screens, req.params.id, req.oa!, 'That screen');
    return ser(await ctx.d.c.deviceLogs.find({ screenId: String(s._id) }).sort({ at: -1 }).limit(200).toArray());
  });

  // --- Groups ---
  const GroupInput = z.object({ name: z.string().trim().min(1).max(80), locationId: z.string().optional().nullable() });
  r.get('/screen-groups', { preHandler: any }, async (req) => ser(await ctx.d.c.screenGroups.find({ orgId: req.oa!.org._id }).sort({ name: 1 }).toArray()));
  r.post('/screen-groups', { preHandler: admin, schema: { body: GroupInput } }, async (req) => {
    const doc = { _id: new ObjectId(), orgId: req.oa!.org._id, name: req.body.name, locationId: req.body.locationId ?? null, createdAt: new Date() };
    await ctx.d.c.screenGroups.insertOne(doc);
    await audit(ctx, doc.orgId, req.oa!.actor, 'group.create', { type: 'group', id: String(doc._id), name: doc.name });
    changed(ctx, req.oa!, 'group');
    return ser(doc);
  });
  r.patch('/screen-groups/:id', { preHandler: admin, schema: { params: IdParam, body: GroupInput.partial() } }, async (req) => {
    const g = await ctx.d.c.screenGroups.findOneAndUpdate({ _id: toOid(req.params.id), orgId: req.oa!.org._id }, { $set: req.body as any }, { returnDocument: 'after' });
    if (!g) throw notFound('That group');
    changed(ctx, req.oa!, 'group');
    return ser(g);
  });
  r.delete('/screen-groups/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const id = req.params.id;
    await ctx.d.c.screenGroups.deleteOne({ _id: toOid(id), orgId: oa.org._id });
    await ctx.d.c.screens.updateMany({ orgId: oa.org._id }, { $pull: { groupIds: id } } as any);
    await ctx.d.c.schedules.deleteMany({ orgId: oa.org._id, targetType: 'group', targetId: id });
    changed(ctx, oa, 'group');
    return { ok: true };
  });
}
