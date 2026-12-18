import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { isPsd, psdToPng } from './psd.js';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import type { AssetDoc, RenditionDoc } from '../db.js';
import { emitHook } from './webhooks.js';
import { memoryLimitMb, videoProfile, type VideoProfile } from './videoProfile.js';

export interface VideoProbe {
  width: number; height: number; durationSec: number; fps: number; codec: string; profile?: string; pixFmt?: string; hasAudio: boolean; audioCodec?: string;
  bitRate: number; container: string; hdr: boolean; rotation: number;
}

/** A failure worth trying again: ffmpeg was killed (almost always out of memory) or stopped making progress, or the network dropped. */
export class TransientError extends Error { transient = true; }
const isTransient = (e: any) => !!e?.transient || ['ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EPIPE', 'EAI_AGAIN'].includes(e?.code) || ['TimeoutError', 'NetworkingError'].includes(e?.name) || e?.$metadata?.httpStatusCode >= 500;

function run(cmd: string, args: string[], opts: { onLine?: (l: string) => void; stallMs?: number } = {}): Promise<{ code: number; signal: string | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = ''; let buf = ''; let stalled = false;
    // A conversion that stops reporting for this long is hung. Kill it so the job can be retried instead of sitting there forever.
    let timer: NodeJS.Timeout | undefined;
    const kick = () => { if (!opts.stallMs) return; clearTimeout(timer); timer = setTimeout(() => { stalled = true; p.kill('SIGKILL'); }, opts.stallMs); };
    kick();
    p.stdout.on('data', (d) => { kick(); const s = d.toString(); if (opts.onLine) { buf += s; const lines = buf.split('\n'); buf = lines.pop() ?? ''; lines.forEach(opts.onLine); } else stdout += s; });
    p.stderr.on('data', (d) => { kick(); stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-20000); });
    p.on('error', (e) => { clearTimeout(timer); reject(new Error(`${cmd} could not start: ${e.message}`)); });
    p.on('close', (code, signal) => { clearTimeout(timer); if (stalled) return reject(new TransientError('The video conversion stopped responding.')); resolve({ code: code ?? 1, signal, stdout, stderr }); });
  });
}

/** Turns a finished ffmpeg run into an error. A kill signal is not the file's fault, so it is retryable. */
function ffmpegFailure(r: { code: number; signal: string | null; stderr: string }, what: string): Error {
  if (r.signal) return new TransientError(`${what} The server ran out of memory or the conversion was interrupted.`);
  return new Error(`${what} ` + r.stderr.split('\n').filter(Boolean).slice(-2).join(' '));
}

export async function probeVideo(ctx: Pick<Ctx, 'cfg'>, file: string): Promise<VideoProbe> {
  const r = await run(ctx.cfg.FFPROBE_PATH, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  if (r.code !== 0) throw new Error('This file could not be read as a video.');
  const j = JSON.parse(r.stdout);
  const v = (j.streams ?? []).find((s: any) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
  if (!v) throw new Error('No video track found in this file.');
  const a = (j.streams ?? []).find((s: any) => s.codec_type === 'audio');
  const [n, d] = String(v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate).split('/').map(Number);
  const fps = d ? n / d : n || 30;
  const rot = Number(v.side_data_list?.find((x: any) => x.rotation != null)?.rotation ?? v.tags?.rotate ?? 0);
  const swap = Math.abs(rot) === 90 || Math.abs(rot) === 270;
  const duration = Number(j.format?.duration ?? v.duration ?? 0);
  if (!duration || !isFinite(duration)) throw new Error('This video has no readable duration.');
  return {
    width: swap ? v.height : v.width, height: swap ? v.width : v.height, durationSec: duration, fps, codec: v.codec_name, profile: v.profile, pixFmt: v.pix_fmt,
    hasAudio: !!a, audioCodec: a?.codec_name, bitRate: Number(j.format?.bit_rate ?? 0), container: String(j.format?.format_name ?? ''),
    hdr: ['smpte2084', 'arib-std-b67'].includes(v.color_transfer), rotation: rot,
  };
}

export async function probeImage(file: string) {
  const meta = await sharp(file, { failOn: 'error', animated: false }).metadata();
  if (!meta.width || !meta.height) throw new Error('This image could not be read.');
  return { width: meta.orientation && meta.orientation >= 5 ? meta.height : meta.width, height: meta.orientation && meta.orientation >= 5 ? meta.width : meta.height, hasAlpha: !!meta.hasAlpha, format: meta.format };
}

let zscaleChecked: boolean | null = null;
async function hasZscale(ctx: Pick<Ctx, 'cfg'>) {
  if (zscaleChecked != null) return zscaleChecked;
  const r = await run(ctx.cfg.FFMPEG_PATH, ['-hide_banner', '-filters']).catch(() => ({ stdout: '', code: 1, stderr: '' }));
  zscaleChecked = /zscale/.test(r.stdout) && /tonemap/.test(r.stdout);
  return zscaleChecked;
}

function isCompliant(p: VideoProbe): boolean {
  const fpsOk = [30, 60].some((t) => Math.abs(p.fps - t) < 0.2) || Math.abs(p.fps - 29.97) < 0.05 || Math.abs(p.fps - 59.94) < 0.05;
  const capH = p.height > 1088 ? 2160 : 1080;
  const maxBr = capH === 2160 ? 40_000_000 : 20_000_000;
  return p.codec === 'h264' && ['High', 'Main', 'Constrained Baseline', 'Baseline'].includes(p.profile ?? 'High') && p.pixFmt === 'yuv420p' && !p.hdr && fpsOk
    && p.height <= 2160 && p.width <= 3840 && /mp4|mov/.test(p.container) && (!p.hasAudio || p.audioCodec === 'aac') && (p.bitRate === 0 || p.bitRate <= maxBr) && p.rotation === 0;
}

async function transcode(ctx: Pick<Ctx, 'cfg'>, src: string, dest: string, p: VideoProbe, capH: number, onProgress: (frac: number) => void, prof: VideoProfile) {
  const fps = p.fps <= 30.5 ? 30 : 60;
  const targetH = Math.min(capH, p.height);
  const scale = `scale=-2:${targetH % 2 ? targetH - 1 : targetH}`;
  const roomy = prof.name === 'roomy';
  const filters: string[] = [];
  // Tone mapping works on 32-bit float frames (about 100 MB each at 4K), so on small machines shrink the picture first.
  if (!roomy) filters.push(scale);
  if (p.hdr && (await hasZscale(ctx))) filters.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
  else if (p.hdr) filters.push('colorspace=all=bt709:iall=bt2020:fast=1');
  if (roomy) filters.push(scale);
  filters.push(`fps=${fps}`, 'format=yuv420p');
  const maxrate = capH >= 2160 ? '35M' : '12M';
  const args = ['-y', '-hide_banner', '-nostdin', ...(prof.decodeThreads ? ['-threads', String(prof.decodeThreads)] : []), '-i', src, '-map', '0:v:0', '-map', '0:a:0?',
    ...(prof.encodeThreads ? ['-threads', String(prof.encodeThreads), '-filter_threads', '1', '-filter_complex_threads', '1'] : []),
    '-vf', filters.join(','), '-c:v', 'libx264', '-profile:v', 'high', '-preset', prof.preset, '-crf', '21',
    '-maxrate', maxrate, '-bufsize', roomy ? (capH >= 2160 ? '70M' : '24M') : maxrate, ...(prof.x264 ? ['-x264-params', prof.x264] : []),
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', '-metadata:s:v:0', 'rotate=0', '-progress', 'pipe:1', dest];
  const r = await run(ctx.cfg.FFMPEG_PATH, args, {
    stallMs: STALL_MS,
    onLine: (l) => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && p.durationSec) onProgress(Math.min(0.99, Number(m[1]) / 1e6 / p.durationSec)); },
  });
  if (r.code !== 0 || r.signal) throw ffmpegFailure(r, 'The video could not be converted.');
}

/** How long ffmpeg may go without printing anything before it is treated as hung. It prints progress about twice a second. */
const STALL_MS = 3 * 60_000;

async function addRendition(ctx: Ctx, asset: AssetDoc, fileOrBuf: string | Buffer, kind: RenditionDoc['kind'], mime: string, ext: string, extra: Partial<RenditionDoc> = {}): Promise<RenditionDoc> {
  const stored = typeof fileOrBuf === 'string' ? await ctx.storage.putFile(fileOrBuf, ext) : await ctx.storage.putBuffer(fileOrBuf, ext);
  const doc: RenditionDoc = { _id: new ObjectId(), orgId: asset.orgId, assetId: asset._id, kind, blobKey: stored.blobKey, sha256: stored.sha256, bytes: stored.bytes, mime, status: 'ready', createdAt: new Date(), ...extra };
  await ctx.d.c.renditions.insertOne(doc);
  return doc;
}

async function setProgress(ctx: Ctx, a: AssetDoc, progress: number) {
  await ctx.d.c.assets.updateOne({ _id: a._id }, { $set: { progress } });
  await ctx.events.publish({ type: 'asset.progress', orgId: String(a.orgId), assetId: String(a._id), progress });
}

/** A worker that has not reported in for this long is presumed dead (killed, restarted or out of memory). */
export const HEARTBEAT_STALE_MS = 2 * 60_000;
export const MAX_ATTEMPTS = 3;
const HEARTBEAT_EVERY_MS = 15_000;
const RETRY_DELAY_SEC = 5;

export function giveUpMessage(a: Pick<AssetDoc, 'type'>) {
  return a.type === 'video'
    ? 'Processing was interrupted several times, most likely because the server ran out of memory. Try a shorter or lower-resolution video, then use Reprocess.'
    : 'Processing was interrupted several times. Use Reprocess to try again.';
}

/**
 * Takes the asset for processing. Returns null when another worker is actively on it (fresh heartbeat), so a duplicate or
 * late-arriving job does nothing. A claim counts as an attempt; after MAX_ATTEMPTS the asset is failed instead of looping forever.
 */
async function claim(ctx: Ctx, assetId: string): Promise<{ asset: AssetDoc; attempt: number } | null> {
  const { c } = ctx.d; const id = new ObjectId(assetId);
  const stale = new Date(Date.now() - HEARTBEAT_STALE_MS);
  const asset = await c.assets.findOneAndUpdate(
    { _id: id, $or: [{ status: { $ne: 'processing' } }, { heartbeatAt: null }, { heartbeatAt: { $lt: stale } }] },
    { $set: { status: 'processing', heartbeatAt: new Date(), error: null }, $inc: { attempts: 1 } }, { returnDocument: 'after' });
  if (!asset) return null;
  const attempt = asset.attempts ?? 1;
  if (attempt > MAX_ATTEMPTS) {
    await c.assets.updateOne({ _id: id }, { $set: { status: 'failed', error: giveUpMessage(asset), heartbeatAt: null, updatedAt: new Date() } });
    void announceFailure(ctx, asset, giveUpMessage(asset));
    await ctx.events.publish({ type: 'asset.updated', orgId: String(asset.orgId), assetId });
    return null;
  }
  return { asset, attempt };
}

// On a small instance, keep sharp from holding on to decoded images between jobs.
if (memoryLimitMb(Number(process.env.PROCESSING_MEMORY_MB) || null) < 1536) { sharp.cache(false); sharp.concurrency(1); }

/** Tells webhooks a file could not be processed. Pictures the app makes itself (calendar slides, urgent messages) stay quiet. */
async function announceFailure(ctx: Ctx, a: AssetDoc, error?: string | null) {
  if (a.tags?.some((t) => t === 'calendar-board' || t === 'urgent-message')) return;
  const org = await ctx.d.c.orgs.findOne({ _id: a.orgId }); if (org) emitHook(ctx, org, 'asset.failed', { title: a.name, error: error ?? undefined, path: '/media' });
}

export async function processAsset(ctx: Ctx, assetId: string): Promise<void> {
  const { c } = ctx.d;
  const claimed = await claim(ctx, assetId);
  if (!claimed) return;
  const { asset, attempt } = claimed;
  // Report in while working so a crashed worker can be told apart from a slow one.
  const beat = setInterval(() => { void c.assets.updateOne({ _id: asset._id }, { $set: { heartbeatAt: new Date() } }).catch(() => {}); }, HEARTBEAT_EVERY_MS);
  let retry = false;
  try {
    await c.assets.updateOne({ _id: asset._id }, { $set: { progress: 0 } });
    await c.renditions.deleteMany({ assetId: asset._id, kind: { $in: ['playback', 'poster'] } });
    if (asset.type === 'image') await processImage(ctx, asset);
    else if (asset.type === 'video') await processVideo(ctx, asset, attempt);
    else if (asset.type === 'url') { const { captureUrl } = await import('./snapshot.js'); await captureUrl(ctx, asset); }
    await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'ready', progress: 1, error: null, heartbeatAt: null, updatedAt: new Date() } });
  } catch (e: any) {
    ctx.log.error({ err: e, assetId, attempt }, 'asset processing failed');
    retry = isTransient(e) && attempt < MAX_ATTEMPTS;
    if (retry) {
      await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'processing', progress: 0, heartbeatAt: null, error: `Interrupted (${String(e?.message ?? e).slice(0, 160)}) Retrying, attempt ${attempt + 1} of ${MAX_ATTEMPTS}.`, updatedAt: new Date() } });
    } else {
      await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'failed', heartbeatAt: null, error: String(e?.message ?? e).slice(0, 400), updatedAt: new Date() } });
      void announceFailure(ctx, asset, String(e?.message ?? e).slice(0, 200));
    }
  } finally { clearInterval(beat); }
  if (retry) await ctx.jobs.enqueueProcess(assetId, RETRY_DELAY_SEC);
  await ctx.events.publish({ type: 'asset.updated', orgId: String(asset.orgId), assetId });
  ctx.timelines.schedule(asset.orgId);
}

/**
 * Picks up assets whose worker disappeared (the process was killed, the dyno restarted, a crash) so they do not sit on
 * "processing" forever. Runs every minute from the worker, and once when it starts.
 */
export async function recoverStuckAssets(ctx: Ctx): Promise<number> {
  const { c } = ctx.d;
  const stale = new Date(Date.now() - HEARTBEAT_STALE_MS);
  const lost = await c.assets.find({ status: 'processing', $or: [{ heartbeatAt: { $lt: stale } }, { heartbeatAt: null, updatedAt: { $lt: stale } }] }).toArray();
  for (const a of lost) {
    if ((a.attempts ?? 0) >= MAX_ATTEMPTS) {
      await c.assets.updateOne({ _id: a._id, status: 'processing' }, { $set: { status: 'failed', error: giveUpMessage(a), heartbeatAt: null, updatedAt: new Date() } });
      void announceFailure(ctx, a, giveUpMessage(a));
      await ctx.events.publish({ type: 'asset.updated', orgId: String(a.orgId), assetId: String(a._id) });
    } else {
      ctx.log.warn({ assetId: String(a._id), attempts: a.attempts ?? 0 }, 'restarting stuck asset processing');
      await ctx.jobs.enqueueProcess(String(a._id));
    }
  }
  return lost.length;
}

/** Photoshop files are flattened to a temporary PNG so the rest of the pipeline can treat them like any image. */
export async function decodable(ctx: Ctx, file: string, filename?: string): Promise<{ path: string; cleanup: () => Promise<void> }> {
  if (!isPsd(filename)) return { path: file, cleanup: async () => {} };
  await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true });
  const tmp = path.join(ctx.cfg.tmpPathAbs, `psd-${crypto.randomBytes(6).toString('hex')}.png`);
  await fsp.writeFile(tmp, await psdToPng(file));
  return { path: tmp, cleanup: () => fsp.rm(tmp, { force: true }) };
}

async function processImage(ctx: Ctx, asset: AssetDoc) {
  const orig = await ctx.storage.localPath(asset.source.blobKey!);
  const dec = await decodable(ctx, orig.path, asset.source.filename).catch(async (e) => { await orig.release(); throw e; });
  const src = { path: dec.path, release: async () => { await dec.cleanup(); await orig.release(); } };
  try {
    const meta = await probeImage(src.path);
    const base = () => sharp(src.path, { failOn: 'error', animated: false }).rotate().toColorspace('srgb');
    // Only keep PNG when pixels are genuinely transparent; PSD/PNG exports often carry an all-opaque alpha channel.
    let alpha = !!meta.hasAlpha;
    if (alpha) {
      const st = await sharp(src.path, { failOn: 'error', animated: false }).stats();
      const a = st.channels[st.channels.length - 1];
      if (a && a.min >= 250) alpha = false;
    }
    const edge = ctx.cfg.IMAGE_MAX_EDGE;
    let pipeline = base().resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true });
    if (!alpha) pipeline = pipeline.flatten({ background: '#000000' });
    const out = alpha
      ? await pipeline.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer({ resolveWithObject: true })
      : await pipeline.jpeg({ quality: ctx.cfg.IMAGE_JPEG_QUALITY, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
    await addRendition(ctx, asset, out.data, 'playback', alpha ? 'image/png' : 'image/jpeg', alpha ? '.png' : '.jpg', { width: out.info.width, height: out.info.height });
    // Anything larger than HD also gets a 1920x1080 variant for screens that can't use the big one.
    if (out.info.width > 1920 || out.info.height > 1080) {
      let hp = base().resize({ width: 1920, height: 1080, fit: 'inside', withoutEnlargement: true });
      if (!alpha) hp = hp.flatten({ background: '#000000' });
      const hd = alpha ? await hp.png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer({ resolveWithObject: true }) : await hp.jpeg({ quality: ctx.cfg.IMAGE_JPEG_QUALITY, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
      await addRendition(ctx, asset, hd.data, 'playback', alpha ? 'image/png' : 'image/jpeg', alpha ? '.png' : '.jpg', { width: hd.info.width, height: hd.info.height, variant: 'hd' });
    }
    const poster = await base().resize({ width: 960, withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    await addRendition(ctx, asset, poster.data, 'poster', 'image/jpeg', '.jpg', { width: poster.info.width, height: poster.info.height });
    await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { meta: { width: meta.width, height: meta.height, hasAlpha: alpha } } });
  } finally { await src.release(); }
}

async function processVideo(ctx: Ctx, asset: AssetDoc, attempt = 1) {
  const prof = videoProfile(memoryLimitMb(ctx.cfg.PROCESSING_MEMORY_MB), attempt);
  ctx.log.info({ assetId: String(asset._id), attempt, profile: prof.name }, 'converting video');
  const src = await ctx.storage.localPath(asset.source.blobKey!);
  const work = path.join(ctx.cfg.tmpPathAbs, `vid-${crypto.randomBytes(6).toString('hex')}`);
  await fsp.mkdir(work, { recursive: true });
  try {
    const p = await probeVideo(ctx, src.path);
    const compliant = isCompliant(p);
    // Re-encoding 4K needs memory a small instance does not have. A 4K file that is already compliant is only copied, so it keeps its 4K version.
    const is4k = p.height > 1088 && p.height >= 1800 && (compliant || prof.maxHeight >= 2160);
    const capH = is4k ? 2160 : 1080;
    let lastEmit = 0;
    const onProgress = (f: number) => { const now = Date.now(); if (now - lastEmit > 800) { lastEmit = now; void setProgress(ctx, asset, f); } };
    const main = path.join(work, 'playback.mp4');
    if (compliant && p.height <= capH) {
      const r = await run(ctx.cfg.FFMPEG_PATH, ['-y', '-hide_banner', '-nostdin', '-i', src.path, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', '-progress', 'pipe:1', main], { stallMs: STALL_MS, onLine: () => {} });
      if (r.code !== 0 || r.signal) throw ffmpegFailure(r, 'The video could not be prepared.');
    } else await transcode(ctx, src.path, main, p, capH, onProgress, prof);
    const out = await probeVideo(ctx, main);
    await addRendition(ctx, asset, main, 'playback', 'video/mp4', '.mp4', { width: out.width, height: out.height, variant: is4k ? 'uhd' : undefined });
    if (is4k) {
      const hd = path.join(work, 'hd.mp4');
      await transcode(ctx, src.path, hd, p, 1080, () => {}, prof);
      const hp = await probeVideo(ctx, hd);
      await addRendition(ctx, asset, hd, 'playback', 'video/mp4', '.mp4', { width: hp.width, height: hp.height, variant: 'hd' });
    }
    const posterFile = path.join(work, 'poster.jpg');
    const r = await run(ctx.cfg.FFMPEG_PATH, ['-y', '-hide_banner', '-nostdin', '-threads', '1', '-ss', String(Math.min(1, p.durationSec / 2)), '-i', main, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', posterFile]);
    if (r.code === 0) await addRendition(ctx, asset, posterFile, 'poster', 'image/jpeg', '.jpg', { width: 640 });
    await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { meta: { width: out.width, height: out.height, durationSec: out.durationSec, codec: 'h264', fps: out.fps, hasAudio: out.hasAudio } } });
  } finally { await src.release(); await fsp.rm(work, { recursive: true, force: true }); }
}
