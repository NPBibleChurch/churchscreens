import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { ObjectId } from 'mongodb';
import type { WebSocket } from 'ws';
import type { Ctx } from '../context.js';
import type { DeviceDoc, ScreenDoc } from '../db.js';
import { HttpError } from '../http.js';
import { formatCode, hashToken, pairingCode, signAsset, verifyAssetSig } from '../security.js';
import type { BusEvent } from '../events.js';

const PairStart = z.object({ platform: z.string().min(1).max(40), model: z.string().max(120).default(''), nonce: z.string().min(16).max(128), agentVersion: z.string().max(40).optional(), capabilities: z.array(z.string()).default([]) });
const Heartbeat = z.object({
  agentVersion: z.string().optional(), capabilities: z.array(z.string()).optional(),
  nowPlaying: z.object({ slideId: z.string().optional(), title: z.string().optional(), playlist: z.string().nullable().optional() }).nullable().optional(),
  cache: z.object({ usedBytes: z.number().optional(), freeBytes: z.number().optional() }).optional(),
  health: z.record(z.string(), z.unknown()).optional(), etag: z.string().optional(),
});

export type DeviceAuth = { device: DeviceDoc; screen: ScreenDoc };

export async function deviceAuth(ctx: Ctx, req: FastifyRequest): Promise<DeviceAuth> {
  const h = req.headers.authorization; const q = (req.query as any)?.token as string | undefined;
  const tok = h?.startsWith('Bearer csdev_') ? h.slice(7) : q?.startsWith('csdev_') ? q : null;
  if (!tok) throw new HttpError(401, 'Device token required.', 'unauthenticated');
  const device = await ctx.d.c.devices.findOne({ tokenHash: hashToken(tok) });
  if (!device || device.revokedAt) throw new HttpError(401, 'This device was removed. Pair it again.', 'revoked');
  const screen = await ctx.d.c.screens.findOne({ _id: new ObjectId(device.screenId) });
  if (!screen) throw new HttpError(401, 'This screen was deleted. Pair it again.', 'revoked');
  return { device, screen };
}

/** Content types /blob may serve inline. Anything else (including client-declared svg/html) is sent as an opaque download. */
const SAFE_BLOB_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/tiff', 'video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'audio/mp4', 'audio/aac']);

export async function serveBlob(ctx: Ctx, req: FastifyRequest, reply: FastifyReply, sha256: string) {
  const rend = await ctx.d.c.renditions.findOne({ sha256, status: 'ready' });
  if (!rend) throw new HttpError(404, 'File not found.', 'not_found');
  const safe = SAFE_BLOB_MIME.has(rend.mime);
  const mime = safe ? rend.mime : 'application/octet-stream';
  const url = await ctx.storage.signedUrl(rend.blobKey, 300, mime);
  if (url) return reply.redirect(url, 302);
  const st = await ctx.storage.stat(rend.blobKey);
  if (!st) throw new HttpError(404, 'File not found.', 'not_found');
  reply.header('Content-Type', mime).header('X-Content-Type-Options', 'nosniff').header('Content-Security-Policy', "default-src 'none'; sandbox").header('Accept-Ranges', 'bytes').header('ETag', `"${sha256}"`).header('Cache-Control', 'private, max-age=31536000, immutable');
  if (!safe && !reply.getHeader('Content-Disposition')) reply.header('Content-Disposition', 'attachment');
  if (req.headers['if-none-match'] === `"${sha256}"`) return reply.code(304).send();
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : st.bytes - Number(range[2]); let end = range[1] && range[2] ? Number(range[2]) : st.bytes - 1;
    if (start < 0) start = 0; end = Math.min(end, st.bytes - 1);
    if (start > end || start >= st.bytes) return reply.code(416).header('Content-Range', `bytes */${st.bytes}`).send();
    reply.code(206).header('Content-Range', `bytes ${start}-${end}/${st.bytes}`).header('Content-Length', end - start + 1);
    return reply.send(await ctx.storage.createReadStream(rend.blobKey, { start, end }));
  }
  reply.header('Content-Length', st.bytes);
  return reply.send(await ctx.storage.createReadStream(rend.blobKey));
}

export async function deviceRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post('/pair/start', { schema: { body: PairStart }, config: { rateLimit: { max: 12, timeWindow: '1 minute' } } }, async (req) => {
    const b = req.body;
    const existing = await ctx.d.c.pairingCodes.findOne({ deviceNonce: b.nonce, expiresAt: { $gt: new Date() } });
    if (existing) return { code: formatCode(existing.code), expiresAt: existing.expiresAt.toISOString() };
    let code = pairingCode(); while (await ctx.d.c.pairingCodes.findOne({ code, expiresAt: { $gt: new Date() } })) code = pairingCode();
    const expiresAt = new Date(Date.now() + 15 * 60_000);
    await ctx.d.c.pairingCodes.insertOne({ _id: new ObjectId(), code, deviceNonce: b.nonce, platform: b.platform, model: b.model, agentVersion: b.agentVersion, capabilities: b.capabilities, ip: req.ip, expiresAt, claimed: null, createdAt: new Date() });
    return { code: formatCode(code), expiresAt: expiresAt.toISOString() };
  });
  r.get('/pair/poll', { schema: { querystring: z.object({ nonce: z.string().min(16) }) }, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const pc = await ctx.d.c.pairingCodes.findOne({ deviceNonce: req.query.nonce });
    if (!pc || pc.expiresAt < new Date()) throw new HttpError(410, 'This code expired. Ask for a new one.', 'expired');
    if (!pc.claimed) return reply.code(202).send({ status: 'waiting', expiresAt: pc.expiresAt.toISOString() });
    await ctx.d.c.pairingCodes.deleteOne({ _id: pc._id });
    return { status: 'paired', token: pc.claimed.token, screenId: pc.claimed.screenId, deviceId: pc.claimed.deviceId };
  });

  r.get('/manifest', async (req, reply) => {
    const { device, screen } = await deviceAuth(ctx, req);
    const caps = String(req.headers['x-client-capabilities'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (caps.length && caps.join() !== device.capabilities.join()) await ctx.d.c.devices.updateOne({ _id: device._id }, { $set: { capabilities: caps } });
    const capabilities = caps.length ? caps : device.capabilities;
    const compiled = await ctx.timelines.getCompiled(screen);
    const can4k = capabilities.includes('max4k');
    const hdMap: Record<string, string> = compiled.timeline.hdMap ?? {};
    const etag = `"${compiled.etag}${can4k ? '' : '-s'}"`;
    reply.header('ETag', etag).header('Cache-Control', 'no-cache');
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    const swap = (sha?: string | null) => (!can4k && sha && hdMap[sha] ? hdMap[sha] : sha);
    const exp = Math.floor(Date.now() / 1000) + 6 * 3600;
    const segments = (compiled.timeline.segments as any[]).map((s) => ({ ...s, sequence: s.sequence.map((e: any) => ({ ...e, rendition: e.rendition ? `sha256:${swap(e.rendition.replace('sha256:', ''))}` : null })) }));
    const assets = compiled.assets.filter((a) => (can4k ? a.variant !== 'hd' || !Object.values(hdMap).includes(a.sha256) : a.variant === 'hd' || !hdMap[a.sha256])).map((a) => ({ sha256: a.sha256, bytes: a.bytes, mime: a.mime, kind: a.kind, width: a.width, height: a.height, url: `${ctx.cfg.PUBLIC_URL}/device/v1/assets/${a.sha256}?exp=${exp}&sig=${signAsset(ctx.cfg.SESSION_SECRET, a.sha256, exp)}` }));
    const org = await ctx.d.c.orgs.findOne({ _id: screen.orgId });
    const { hdMap: _h, ...timeline } = compiled.timeline;
    void _h;
    return {
      etag: etag.replace(/"/g, ''), serverTime: new Date().toISOString(),
      screen: { id: String(screen._id), name: screen.name, orgName: org?.name, resolution: screen.resolution, frameRate: screen.frameRate, audioEnabled: screen.audioEnabled, timezone: compiled.timeline.timezone },
      timeline: { ...timeline, segments }, assets, capabilities,
    };
  });

  r.get('/assets/:sha256', { schema: { params: z.object({ sha256: z.string().regex(/^[a-f0-9]{64}$/) }), querystring: z.object({ exp: z.coerce.number().optional(), sig: z.string().optional() }) } }, async (req, reply) => {
    const { sha256 } = req.params;
    if (req.query.sig && verifyAssetSig(ctx.cfg.SESSION_SECRET, sha256, req.query.exp ?? 0, req.query.sig)) return serveBlob(ctx, req, reply, sha256);
    const { device } = await deviceAuth(ctx, req); // bearer token: file must belong to the device's org
    if (!(await ctx.d.c.renditions.findOne({ orgId: device.orgId, sha256 }))) throw new HttpError(404, 'File not found.', 'not_found');
    return serveBlob(ctx, req, reply, sha256);
  });

  const applyHeartbeat = async (auth: DeviceAuth, hb: z.infer<typeof Heartbeat>) => {
    const now = new Date();
    const set: any = { lastHeartbeat: hb.health ?? null, lastHeartbeatAt: now };
    if (hb.cache) set.cache = hb.cache; if (hb.agentVersion) set.agentVersion = hb.agentVersion; if (hb.capabilities) set.capabilities = hb.capabilities;
    await ctx.d.c.devices.updateOne({ _id: auth.device._id }, { $set: set });
    await ctx.d.c.screens.updateOne({ _id: auth.screen._id }, { $set: { lastSeen: now, status: 'online', nowPlaying: hb.nowPlaying ?? null, health: hb.health ?? null, outageAlertedAt: null } });
    if (auth.screen.status !== 'online') await ctx.events.publish({ type: 'screen.status', orgId: String(auth.screen.orgId), screenId: String(auth.screen._id), status: 'online' });
    await ctx.events.publish({ type: 'screen.heartbeat', orgId: String(auth.screen.orgId), screenId: String(auth.screen._id), nowPlaying: hb.nowPlaying ?? null, health: hb.health ?? null });
    auth.screen.status = 'online';
  };
  r.post('/heartbeat', { schema: { body: Heartbeat } }, async (req) => { const a = await deviceAuth(ctx, req); await applyHeartbeat(a, req.body); return { ok: true }; });
  r.post('/commands/:id/ack', { schema: { params: z.object({ id: z.string() }) } }, async (req) => { const a = await deviceAuth(ctx, req); await ctx.d.c.commands.updateOne({ _id: new ObjectId(req.params.id), screenId: String(a.screen._id) }, { $set: { ackedAt: new Date() } }); return { ok: true }; });
  r.post('/logs', { schema: { body: z.object({ entries: z.array(z.object({ at: z.string().optional(), level: z.string().default('info'), message: z.string().max(2000) })).max(500) }) } }, async (req) => {
    const a = await deviceAuth(ctx, req);
    if (req.body.entries.length) await ctx.d.c.deviceLogs.insertMany(req.body.entries.map((e) => ({ _id: new ObjectId(), orgId: a.screen.orgId, screenId: String(a.screen._id), deviceId: String(a.device._id), at: e.at ? new Date(e.at) : new Date(), level: e.level, message: e.message })));
    return { ok: true, count: req.body.entries.length };
  });

  // Self-update metadata. Releases are listed in <data>/agent/releases.json (version, url, sha256, ed25519 signature).
  r.get('/agent/latest', { schema: { querystring: z.object({ platform: z.string().default('macos') }) } }, async (req) => {
    const file = path.join(path.dirname(ctx.cfg.storagePathAbs), 'agent', 'releases.json');
    try { const all = JSON.parse(fs.readFileSync(file, 'utf8')); const rel = all[req.query.platform]; if (rel) return rel; } catch { /* none published */ }
    throw new HttpError(404, 'No update is published for this platform.', 'not_found');
  });

  // --- Realtime ---
  const sockets = new Map<string, Set<WebSocket>>();
  const send = (ws: WebSocket, msg: unknown) => { try { ws.send(JSON.stringify(msg)); } catch { /* closed */ } };
  ctx.events.on((e: BusEvent) => {
    if (!e.screenId) return; const set = sockets.get(e.screenId); if (!set) return;
    if (e.type === 'manifest.changed') set.forEach((ws) => send(ws, { type: 'manifest.changed', etag: e.etag }));
    else if (e.type === 'command') set.forEach((ws) => send(ws, { type: 'command', id: e.commandId, command: e.command }));
    else if (e.type === 'device.revoked') set.forEach((ws) => { send(ws, { type: 'revoked' }); ws.close(); });
  });
  app.get('/socket', { websocket: true }, async (socket, req) => {
    let auth: DeviceAuth;
    try { auth = await deviceAuth(ctx, req); } catch { socket.close(4401, 'unauthorized'); return; }
    const id = String(auth.screen._id);
    (sockets.get(id) ?? sockets.set(id, new Set()).get(id)!).add(socket);
    send(socket, { type: 'hello', serverTime: new Date().toISOString() });
    const pending = await ctx.d.c.commands.find({ screenId: id, ackedAt: null as any }).sort({ createdAt: 1 }).limit(10).toArray();
    for (const c of pending) { send(socket, { type: 'command', id: String(c._id), command: c.command }); await ctx.d.c.commands.updateOne({ _id: c._id }, { $set: { deliveredAt: new Date() } }); }
    socket.on('message', async (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (m.type === 'heartbeat') { const hb = Heartbeat.parse(m); await applyHeartbeat(auth, hb); if (hb.etag) { const c = await ctx.d.c.compiled.findOne({ screenId: id }); if (c && !hb.etag.startsWith(c.etag)) send(socket, { type: 'manifest.changed', etag: c.etag }); } }
        else if (m.type === 'ack' && m.id) await ctx.d.c.commands.updateOne({ _id: new ObjectId(m.id), screenId: id }, { $set: { ackedAt: new Date() } });
      } catch { /* ignore malformed */ }
    });
    socket.on('close', () => { sockets.get(id)?.delete(socket); });
  });
}
