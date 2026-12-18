import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../../context.js';
import type { AssetDoc, RenditionDoc } from '../../db.js';
import { HttpError, bad, guard, notFound, type OrgAuth } from '../../http.js';
import { audit } from '../../audit.js';
import { decodable, probeImage, probeVideo } from '../../services/media.js';
import { isPsd } from '../../services/psd.js';
import { assertPublicUrl } from '../../services/snapshot.js';
import { IdParam, blobUrl, changed, getOwned, orgStorageBytes, toOid } from './util.js';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.tif', '.tiff', '.psd']);
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv']);
/** Image formats we accept, keyed by what sharp actually detects in the file (not the name or the client's MIME). SVG is deliberately absent: it can carry script. */
const IMAGE_MIME: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', tiff: 'image/tiff', heif: 'image/avif' };
const PSD_MIME = 'image/vnd.adobe.photoshop';
const VIDEO_MIME: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska' };

export function assetJson(ctx: Ctx, a: AssetDoc, rends: RenditionDoc[] = []) {
  const poster = rends.find((r) => r.kind === 'poster');
  const playback = rends.find((r) => r.kind === 'playback' && r.variant !== 'hd');
  const snap = [...rends].reverse().find((r) => r.kind === 'snapshot');
  const preview = a.type === 'image' ? playback : a.type === 'url' ? snap : playback;
  return {
    id: String(a._id), type: a.type, name: a.name, status: a.status, progress: a.progress ?? (a.status === 'ready' ? 1 : 0), error: a.error ?? null, attempts: a.attempts ?? 0, tags: a.tags, meta: a.meta,
    design: a.design ?? null,
    source: { filename: a.source.filename, mime: a.source.mime, bytes: a.source.bytes, url: a.source.url }, refreshEverySec: a.refreshEverySec, stream: a.stream ? { live: a.stream.live, checkedAt: a.stream.checkedAt?.toISOString() } : undefined,
    posterUrl: poster ? blobUrl(ctx, poster.sha256) : preview && a.type !== 'video' ? blobUrl(ctx, preview.sha256) : null,
    previewUrl: preview ? blobUrl(ctx, preview.sha256) : null, capturedAt: snap?.capturedAt?.toISOString(),
    storedBytes: rends.reduce((n, r) => n + r.bytes, 0), createdAt: a.createdAt.toISOString(),
  };
}

export async function assetsJson(ctx: Ctx, assets: AssetDoc[]) {
  const rends = await ctx.d.c.renditions.find({ assetId: { $in: assets.map((a) => a._id) } }).sort({ createdAt: 1 }).toArray();
  return assets.map((a) => assetJson(ctx, a, rends.filter((r) => String(r.assetId) === String(a._id))));
}

/** Removes an asset, its renditions, and any stored file nothing else uses. */
export async function purgeAsset(ctx: Ctx, a: AssetDoc) {
  const rs = await ctx.d.c.renditions.find({ assetId: a._id }).toArray();
  await ctx.d.c.renditions.deleteMany({ assetId: a._id });
  for (const x of rs) if (!(await ctx.d.c.renditions.countDocuments({ blobKey: x.blobKey })) && !(await ctx.d.c.assets.countDocuments({ 'source.blobKey': x.blobKey, _id: { $ne: a._id } }))) await ctx.storage.remove(x.blobKey).catch(() => {});
  await ctx.d.c.assets.deleteOne({ _id: a._id });
  await ctx.jobs.cancelFor(String(a._id));
}

async function checkQuota(ctx: Ctx, oa: OrgAuth, incoming: number) {
  const mb = oa.org.settings.maxUploadMb;
  if (incoming > mb * 1024 * 1024) throw new HttpError(413, `That file is larger than the ${mb} MB limit for uploads.`, 'too_large');
  const q = oa.org.quotas?.storageBytes;
  if (!ctx.cfg.SELF_HOSTED && q != null && (await orgStorageBytes(ctx, oa.org._id)).total + incoming * 2 > q) throw new HttpError(413, 'This organization is out of storage space.', 'quota');
}

/** Validates the file, stores the original, and queues processing. Bad files fail here, not on a Sunday. */
export async function createAssetFromFile(ctx: Ctx, oa: OrgAuth, f: { tmpPath: string; filename: string; mime?: string; name?: string; tags?: string[]; quiet?: boolean }): Promise<AssetDoc> {
  const ext = path.extname(f.filename).toLowerCase();
  const stat = await fsp.stat(f.tmpPath);
  await checkQuota(ctx, oa, stat.size);
  let type: 'image' | 'video';
  if (IMAGE_EXT.has(ext) || f.mime?.startsWith('image/')) type = 'image';
  else if (VIDEO_EXT.has(ext) || f.mime?.startsWith('video/')) type = 'video';
  else throw new HttpError(415, 'That file type is not supported. Upload a JPG, PNG, WebP, GIF, PSD, or an MP4, MOV or WebM video.', 'unsupported');
  const meta: AssetDoc['meta'] = {};
  let mime = 'application/octet-stream';
  try {
    if (type === 'image') {
      const psd = isPsd(f.filename);
      const dec = await decodable(ctx, f.tmpPath, f.filename);
      let m: Awaited<ReturnType<typeof probeImage>>;
      try { m = await probeImage(dec.path); } finally { await dec.cleanup(); }
      const known = psd ? PSD_MIME : IMAGE_MIME[String(m.format)];
      if (!known) throw new Error('That image format is not supported. Use JPG, PNG, WebP, GIF, AVIF or PSD.');
      mime = known;
      Object.assign(meta, { width: m.width, height: m.height, hasAlpha: m.hasAlpha });
    }
    else { const p = await probeVideo(ctx, f.tmpPath); mime = VIDEO_MIME[ext] ?? 'video/mp4'; Object.assign(meta, { width: p.width, height: p.height, durationSec: p.durationSec, fps: p.fps, hasAudio: p.hasAudio, codec: p.codec }); }
  } catch (e: any) { throw new HttpError(422, String(e?.message ?? 'That file could not be read.') + ' Try exporting it again from the app that made it.', 'undecodable'); }
  const stored = await ctx.storage.putFile(f.tmpPath, ext);
  const now = new Date();
  const asset: AssetDoc = {
    _id: new ObjectId(), orgId: oa.org._id, type, name: (f.name || path.basename(f.filename, ext)).slice(0, 120), source: { blobKey: stored.blobKey, sha256: stored.sha256, filename: f.filename, mime, bytes: stored.bytes },
    meta, status: 'processing', progress: 0, error: null, tags: f.tags ?? [], createdBy: new ObjectId(oa.actor.userId), createdAt: now, updatedAt: now,
  };
  await ctx.d.c.assets.insertOne(asset);
  await ctx.d.c.renditions.insertOne({ _id: new ObjectId(), orgId: oa.org._id, assetId: asset._id, kind: 'original', blobKey: stored.blobKey, sha256: stored.sha256, bytes: stored.bytes, mime, width: meta.width, height: meta.height, status: 'ready', createdAt: now });
  if (!f.quiet) await audit(ctx, oa.org._id, oa.actor, 'asset.upload', { type: 'asset', id: String(asset._id), name: asset.name });
  await ctx.jobs.enqueueProcess(String(asset._id));
  void ctx.events.publish({ type: 'asset.created', orgId: String(oa.org._id), assetId: String(asset._id) });
  return asset;
}

const tagList = (v?: string) => (v ? v.split(',').map((t) => t.trim()).filter(Boolean) : []);

export async function assetRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const editor = guard(app, ctx, 'editor');

  r.get('/assets', { preHandler: any, schema: { querystring: z.object({ type: z.enum(['image', 'video', 'stream', 'url']).optional(), tag: z.string().optional(), q: z.string().optional(), status: z.string().optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }) } }, async (req) => {
    const { type, tag, q, status, limit } = req.query; const f: any = { orgId: req.oa!.org._id };
    if (type) f.type = type; if (tag) f.tags = tag; if (status) f.status = status;
    if (q) f.name = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const assets = await ctx.d.c.assets.find(f).sort({ createdAt: -1 }).limit(limit).toArray();
    const usage = await ctx.d.c.slides.aggregate<{ _id: string; n: number }>([{ $match: { orgId: req.oa!.org._id, assetId: { $in: assets.map((a) => String(a._id)) } } }, { $group: { _id: '$assetId', n: { $sum: 1 } } }]).toArray();
    const json = await assetsJson(ctx, assets);
    const tags = await ctx.d.c.assets.distinct('tags', { orgId: req.oa!.org._id });
    return { items: json.map((a) => ({ ...a, slideCount: usage.find((u) => u._id === a.id)?.n ?? 0 })), tags: tags.sort() };
  });
  r.get('/assets/:id', { preHandler: any, schema: { params: IdParam } }, async (req) => {
    const a = await getOwned(ctx.d.c.assets, req.params.id, req.oa!, 'That asset');
    return (await assetsJson(ctx, [a]))[0];
  });
  r.get('/assets/:id/renditions', { preHandler: any, schema: { params: IdParam } }, async (req) => {
    const a = await getOwned(ctx.d.c.assets, req.params.id, req.oa!, 'That asset');
    const rs = await ctx.d.c.renditions.find({ assetId: a._id }).sort({ createdAt: 1 }).toArray();
    return rs.map((x) => ({ id: String(x._id), kind: x.kind, variant: x.variant, sha256: x.sha256, bytes: x.bytes, mime: x.mime, width: x.width, height: x.height, capturedAt: x.capturedAt?.toISOString(), url: blobUrl(ctx, x.sha256) }));
  });

  // Upload (multipart) or register a URL / livestream (JSON).
  r.post('/assets', { preHandler: editor }, async (req, reply) => {
    const oa = req.oa!;
    if (req.isMultipart()) {
      let name: string | undefined; let tags: string[] = []; let saved: { tmpPath: string; filename: string; mime?: string } | null = null;
      const limit = oa.org.settings.maxUploadMb * 1024 * 1024;
      await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true });
      try {
        for await (const part of req.parts({ limits: { fileSize: limit, files: 1 } })) {
          if (part.type === 'field') { if (part.fieldname === 'name') name = String(part.value); if (part.fieldname === 'tags') tags = tagList(String(part.value)); }
          else {
            const tmpPath = path.join(ctx.cfg.tmpPathAbs, `up-${crypto.randomBytes(8).toString('hex')}${path.extname(part.filename).toLowerCase()}`);
            await pipeline(part.file, fs.createWriteStream(tmpPath));
            if (part.file.truncated) { await fsp.rm(tmpPath, { force: true }); throw new HttpError(413, `That file is larger than the ${oa.org.settings.maxUploadMb} MB limit for uploads.`, 'too_large'); }
            saved = { tmpPath, filename: part.filename, mime: part.mimetype };
          }
        }
        if (!saved) throw bad('Choose a file to upload.');
        const asset = await createAssetFromFile(ctx, oa, { ...saved, name, tags });
        changed(ctx, oa, 'asset', false);
        reply.code(201);
        return (await assetsJson(ctx, [asset]))[0];
      } finally { if (saved) await fsp.rm(saved.tmpPath, { force: true }); }
    }
    const body = z.object({ type: z.enum(['url', 'stream']), name: z.string().trim().min(1).max(120), url: z.string().url(), refreshEverySec: z.number().int().min(30).max(86400).optional(), tags: z.array(z.string()).optional() }).safeParse(req.body);
    if (!body.success) throw bad('Upload a file, or give a name and address for a web page or livestream.');
    const b = body.data;
    if (b.type === 'url') await assertPublicUrl(b.url, ctx.cfg.ALLOW_PRIVATE_URLS).catch((e) => { throw new HttpError(422, e.message, 'bad_url'); });
    else if (!/^https?:\/\//i.test(b.url)) throw new HttpError(422, 'A livestream address starts with http:// or https:// and usually ends in .m3u8.', 'bad_url');
    const now = new Date();
    const asset: AssetDoc = { _id: new ObjectId(), orgId: oa.org._id, type: b.type, name: b.name, source: { url: b.url }, meta: b.type === 'url' ? { width: 1920, height: 1080 } : {}, status: b.type === 'url' ? 'processing' : 'ready', progress: b.type === 'url' ? 0 : 1, error: null, tags: b.tags ?? [], refreshEverySec: b.type === 'url' ? b.refreshEverySec ?? 300 : undefined, stream: b.type === 'stream' ? { live: null } : undefined, createdBy: new ObjectId(oa.actor.userId), createdAt: now, updatedAt: now };
    await ctx.d.c.assets.insertOne(asset);
    await audit(ctx, oa.org._id, oa.actor, `asset.register.${b.type}`, { type: 'asset', id: String(asset._id), name: asset.name });
    if (b.type === 'url') await ctx.jobs.enqueueProcess(String(asset._id));
    else void import('../../jobs.js').then((m) => m.checkStreams(ctx));
    changed(ctx, oa, 'asset', false);
    reply.code(201);
    return (await assetsJson(ctx, [asset]))[0];
  });

  r.patch('/assets/:id', { preHandler: editor, schema: { params: IdParam, body: z.object({ design: z.record(z.string(), z.unknown()).refine((d) => JSON.stringify(d).length < 8000, 'Design is too large.').optional(), name: z.string().trim().min(1).max(120).optional(), tags: z.array(z.string().trim().min(1).max(40)).optional(), url: z.string().url().optional(), refreshEverySec: z.number().int().min(30).max(86400).optional() }) } }, async (req) => {
    const a = await getOwned(ctx.d.c.assets, req.params.id, req.oa!, 'That asset');
    const set: any = { updatedAt: new Date() };
    if (req.body.design && a.type === 'image') set.design = req.body.design;
    if (req.body.name) set.name = req.body.name; if (req.body.tags) set.tags = req.body.tags;
    if (req.body.url && (a.type === 'url' || a.type === 'stream')) set['source.url'] = req.body.url;
    if (req.body.refreshEverySec && a.type === 'url') set.refreshEverySec = req.body.refreshEverySec;
    await ctx.d.c.assets.updateOne({ _id: a._id }, { $set: set });
    if (req.body.url && a.type === 'url') await ctx.jobs.enqueueProcess(String(a._id));
    changed(ctx, req.oa!, 'asset', !!req.body.url);
    return (await assetsJson(ctx, [(await ctx.d.c.assets.findOne({ _id: a._id }))!]))[0];
  });
  r.post('/assets/:id/reprocess', { preHandler: guard(app, ctx, 'admin'), schema: { params: IdParam } }, async (req) => {
    const a = await getOwned(ctx.d.c.assets, req.params.id, req.oa!, 'That asset');
    if (a.type === 'stream') throw bad('Livestreams are not processed.');
    await ctx.d.c.assets.updateOne({ _id: a._id }, { $set: { status: 'processing', progress: 0, error: null, attempts: 0, heartbeatAt: null } });
    await ctx.jobs.enqueueProcess(String(a._id));
    return { ok: true };
  });
  r.delete('/assets/:id', { preHandler: guard(app, ctx, 'admin'), schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const a = await getOwned(ctx.d.c.assets, req.params.id, oa, 'That asset');
    const used = await ctx.d.c.slides.find({ orgId: oa.org._id, assetId: String(a._id), status: { $ne: 'archived' } }).project({ title: 1 }).toArray();
    if (used.length) throw new HttpError(409, `This is used by ${used.length} slide${used.length === 1 ? '' : 's'} (${used.slice(0, 3).map((s: any) => s.title).join(', ')}). Archive those slides first.`, 'in_use');
    await purgeAsset(ctx, a);
    await audit(ctx, oa.org._id, oa.actor, 'asset.delete', { type: 'asset', id: String(a._id), name: a.name });
    changed(ctx, oa, 'asset');
    return { ok: true };
  });

  // --- Resumable uploads (tus 1.0 core + creation) for large videos ---
  const upDir = path.join(ctx.cfg.tmpPathAbs, 'uploads');
  const tusHeaders = (reply: any) => reply.header('Tus-Resumable', '1.0.0').header('Cache-Control', 'no-store');
  const metaOf = async (id: string) => JSON.parse(await fsp.readFile(path.join(upDir, `${id}.json`), 'utf8').catch(() => { throw notFound('That upload'); }));
  const parseMeta = (h?: string) => Object.fromEntries((h ?? '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.trim().split(' '); return [k, v ? Buffer.from(v, 'base64').toString('utf8') : '']; }));

  r.options('/uploads', async (_req, reply) => tusHeaders(reply).header('Tus-Version', '1.0.0').header('Tus-Extension', 'creation').code(204).send());
  r.post('/uploads', { preHandler: editor }, async (req, reply) => {
    const oa = req.oa!; const len = Number(req.headers['upload-length']);
    if (!len || len < 1) throw bad('Upload-Length is required.');
    await checkQuota(ctx, oa, len);
    const m = parseMeta(req.headers['upload-metadata'] as string | undefined);
    const id = crypto.randomBytes(12).toString('hex');
    await fsp.mkdir(upDir, { recursive: true });
    await fsp.writeFile(path.join(upDir, `${id}.bin`), '');
    await fsp.writeFile(path.join(upDir, `${id}.json`), JSON.stringify({ id, length: len, orgId: String(oa.org._id), userId: oa.actor.userId, filename: m.filename || 'upload', filetype: m.filetype, name: m.name, tags: tagList(m.tags), createdAt: Date.now() }));
    const base = req.url.split('?')[0].replace(/\/$/, '');
    return tusHeaders(reply).header('Location', `${base}/${id}`).code(201).send();
  });
  r.head('/uploads/:id', { preHandler: editor, schema: { params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }) } }, async (req, reply) => {
    const m = await metaOf(req.params.id); if (m.orgId !== String(req.oa!.org._id)) throw notFound('That upload');
    const st = await fsp.stat(path.join(upDir, `${m.id}.bin`));
    return tusHeaders(reply).header('Upload-Offset', String(st.size)).header('Upload-Length', String(m.length)).code(200).send();
  });
  r.patch('/uploads/:id', { preHandler: editor, schema: { params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }) } }, async (req: FastifyRequest<{ Params: { id: string } }>, reply) => {
    const oa = req.oa!; const m = await metaOf(req.params.id); if (m.orgId !== String(oa.org._id) || m.userId !== oa.actor.userId) throw notFound('That upload');
    const file = path.join(upDir, `${m.id}.bin`); const st = await fsp.stat(file);
    if (Number(req.headers['upload-offset']) !== st.size) throw new HttpError(409, 'Upload offset does not match.', 'offset');
    let written = 0; const out = fs.createWriteStream(file, { flags: 'a' });
    const body = req.body as NodeJS.ReadableStream;
    body.on('data', (c: Buffer) => { written += c.length; if (st.size + written > m.length) out.destroy(new Error('too much data')); });
    await pipeline(body, out);
    const offset = st.size + written;
    tusHeaders(reply).header('Upload-Offset', String(offset));
    if (offset === m.length) {
      try {
        const asset = await createAssetFromFile(ctx, oa, { tmpPath: file, filename: m.filename, mime: m.filetype, name: m.name, tags: m.tags });
        reply.header('Upload-Asset-Id', String(asset._id));
        changed(ctx, oa, 'asset', false);
      } finally { await fsp.rm(file, { force: true }); await fsp.rm(path.join(upDir, `${m.id}.json`), { force: true }); }
    }
    return reply.code(204).send();
  });
  r.delete('/uploads/:id', { preHandler: editor, schema: { params: z.object({ id: z.string().regex(/^[a-f0-9]{24}$/) }) } }, async (req, reply) => {
    const m = await metaOf(req.params.id); if (m.orgId !== String(req.oa!.org._id)) throw notFound('That upload');
    await fsp.rm(path.join(upDir, `${m.id}.bin`), { force: true }); await fsp.rm(path.join(upDir, `${m.id}.json`), { force: true });
    return tusHeaders(reply).code(204).send();
  });
  void toOid;
}
