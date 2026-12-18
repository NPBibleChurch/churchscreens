import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { isPsd, psdToPng } from './psd.js';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import type { AssetDoc, RenditionDoc } from '../db.js';

export interface VideoProbe {
  width: number; height: number; durationSec: number; fps: number; codec: string; profile?: string; pixFmt?: string; hasAudio: boolean; audioCodec?: string;
  bitRate: number; container: string; hdr: boolean; rotation: number;
}

function run(cmd: string, args: string[], opts: { onLine?: (l: string) => void } = {}): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = ''; let buf = '';
    p.stdout.on('data', (d) => { const s = d.toString(); if (opts.onLine) { buf += s; const lines = buf.split('\n'); buf = lines.pop() ?? ''; lines.forEach(opts.onLine); } else stdout += s; });
    p.stderr.on('data', (d) => { stderr += d.toString(); if (stderr.length > 20000) stderr = stderr.slice(-20000); });
    p.on('error', (e) => reject(new Error(`${cmd} could not start: ${e.message}`)));
    p.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
  });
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

async function transcode(ctx: Pick<Ctx, 'cfg'>, src: string, dest: string, p: VideoProbe, capH: number, onProgress: (frac: number) => void) {
  const fps = p.fps <= 30.5 ? 30 : 60;
  const filters: string[] = [];
  if (p.hdr && (await hasZscale(ctx))) filters.push('zscale=t=linear:npl=100', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=tonemap=hable:desat=0', 'zscale=t=bt709:m=bt709:r=tv');
  else if (p.hdr) filters.push('colorspace=all=bt709:iall=bt2020:fast=1');
  const targetH = Math.min(capH, p.height);
  filters.push(`scale=-2:${targetH % 2 ? targetH - 1 : targetH}`, `fps=${fps}`, 'format=yuv420p');
  const maxrate = capH >= 2160 ? '35M' : '12M';
  const args = ['-y', '-hide_banner', '-nostdin', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-vf', filters.join(','), '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '21',
    '-maxrate', maxrate, '-bufsize', capH >= 2160 ? '70M' : '24M', '-c:a', 'aac', '-b:a', '160k', '-ac', '2', '-ar', '48000', '-movflags', '+faststart', '-metadata:s:v:0', 'rotate=0', '-progress', 'pipe:1', dest];
  const r = await run(ctx.cfg.FFMPEG_PATH, args, {
    onLine: (l) => { const m = /^out_time_(?:us|ms)=(\d+)/.exec(l); if (m && p.durationSec) onProgress(Math.min(0.99, Number(m[1]) / 1e6 / p.durationSec)); },
  });
  if (r.code !== 0) throw new Error('The video could not be converted. ' + r.stderr.split('\n').filter(Boolean).slice(-2).join(' '));
}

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

export async function processAsset(ctx: Ctx, assetId: string): Promise<void> {
  const { c } = ctx.d;
  const asset = await c.assets.findOne({ _id: new ObjectId(assetId) });
  if (!asset) return;
  try {
    await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'processing', progress: 0, error: null } });
    await c.renditions.deleteMany({ assetId: asset._id, kind: { $in: ['playback', 'poster'] } });
    if (asset.type === 'image') await processImage(ctx, asset);
    else if (asset.type === 'video') await processVideo(ctx, asset);
    else if (asset.type === 'url') { const { captureUrl } = await import('./snapshot.js'); await captureUrl(ctx, asset); }
    await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'ready', progress: 1, updatedAt: new Date() } });
  } catch (e: any) {
    ctx.log.error({ err: e, assetId }, 'asset processing failed');
    await c.assets.updateOne({ _id: asset._id }, { $set: { status: 'failed', error: String(e?.message ?? e).slice(0, 400), updatedAt: new Date() } });
  }
  await ctx.events.publish({ type: 'asset.updated', orgId: String(asset.orgId), assetId });
  ctx.timelines.schedule(asset.orgId);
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

async function processVideo(ctx: Ctx, asset: AssetDoc) {
  const src = await ctx.storage.localPath(asset.source.blobKey!);
  const work = path.join(ctx.cfg.tmpPathAbs, `vid-${crypto.randomBytes(6).toString('hex')}`);
  await fsp.mkdir(work, { recursive: true });
  try {
    const p = await probeVideo(ctx, src.path);
    const is4k = p.height > 1088 && p.height >= 1800;
    const capH = is4k ? 2160 : 1080;
    let lastEmit = 0;
    const onProgress = (f: number) => { const now = Date.now(); if (now - lastEmit > 800) { lastEmit = now; void setProgress(ctx, asset, f); } };
    const main = path.join(work, 'playback.mp4');
    if (isCompliant(p) && p.height <= capH) {
      const r = await run(ctx.cfg.FFMPEG_PATH, ['-y', '-hide_banner', '-nostdin', '-i', src.path, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', main]);
      if (r.code !== 0) throw new Error('The video could not be prepared. ' + r.stderr.split('\n').filter(Boolean).slice(-2).join(' '));
    } else await transcode(ctx, src.path, main, p, capH, onProgress);
    const out = await probeVideo(ctx, main);
    await addRendition(ctx, asset, main, 'playback', 'video/mp4', '.mp4', { width: out.width, height: out.height, variant: is4k ? 'uhd' : undefined });
    if (is4k) {
      const hd = path.join(work, 'hd.mp4');
      await transcode(ctx, src.path, hd, p, 1080, () => {});
      const hp = await probeVideo(ctx, hd);
      await addRendition(ctx, asset, hd, 'playback', 'video/mp4', '.mp4', { width: hp.width, height: hp.height, variant: 'hd' });
    }
    const posterFile = path.join(work, 'poster.jpg');
    const r = await run(ctx.cfg.FFMPEG_PATH, ['-y', '-hide_banner', '-nostdin', '-ss', String(Math.min(1, p.durationSec / 2)), '-i', main, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', posterFile]);
    if (r.code === 0) await addRendition(ctx, asset, posterFile, 'poster', 'image/jpeg', '.jpg', { width: 640 });
    await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { meta: { width: out.width, height: out.height, durationSec: out.durationSec, codec: 'h264', fps: out.fps, hasAudio: out.hasAudio } } });
  } finally { await src.release(); await fsp.rm(work, { recursive: true, force: true }); }
}
