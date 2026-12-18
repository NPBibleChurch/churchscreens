// Video processing recovery: stuck assets are restarted, killed conversions are retried, and a hopeless one ends as failed.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import { MongoClient, ObjectId } from 'mongodb';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { loadConfig } from '../src/config.js';
import { connectDb } from '../src/db.js';
import { createStorage } from '../src/storage.js';
import { createMailer } from '../src/mail.js';
import { Events } from '../src/events.js';
import { Jobs } from '../src/jobs.js';
import { Timelines } from '../src/services/timeline.js';
import { processAsset, recoverStuckAssets, MAX_ATTEMPTS } from '../src/services/media.js';
import { memoryLimitMb, videoProfile } from '../src/services/videoProfile.js';
import type { Ctx } from '../src/context.js';

describe('video profile', () => {
  it('reads the container limit, an override, or falls back to total RAM', () => {
    expect(memoryLimitMb(null, { cgroup: () => 512 * 1024 * 1024, total: () => 64 * 1024 ** 3 })).toBe(512);
    expect(memoryLimitMb(null, { cgroup: () => 1e15, total: () => 8 * 1024 ** 3 })).toBe(8192); // cgroup v1 "no limit"
    expect(memoryLimitMb(2048, { cgroup: () => 512 * 1024 * 1024 })).toBe(2048);
  });
  it('uses the lightest settings on a 512 MB instance and normal ones on a big server', () => {
    const small = videoProfile(512);
    expect(small).toMatchObject({ name: 'minimal', encodeThreads: 1, decodeThreads: 1, maxHeight: 1080 });
    expect(videoProfile(2048)).toMatchObject({ name: 'lean', encodeThreads: 2 });
    expect(videoProfile(8192)).toMatchObject({ name: 'roomy', maxHeight: 2160, x264: null });
  });
  it('drops to the smallest settings and 1080p after a killed attempt', () => {
    expect(videoProfile(8192, 2)).toMatchObject({ name: 'lean', maxHeight: 1080 });
    expect(videoProfile(8192, 3)).toMatchObject({ name: 'minimal', maxHeight: 1080 });
  });
});

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-rec-${Date.now()}`;
let reachable = false;
try { const c = new MongoClient(base, { serverSelectionTimeoutMS: 1500 }); await c.connect(); await c.close(); reachable = true; } catch { /* skip */ }

describe.skipIf(!reachable)('processing recovery', () => {
  let ctx: Ctx; let dir: string;
  const jobsFor = (id: ObjectId) => ctx.d.db.collection('agendaJobs').countDocuments({ name: 'process-asset', 'data.assetId': String(id) });
  const make = async (over: Record<string, unknown>) => {
    const _id = new ObjectId(); const now = new Date();
    await ctx.d.c.assets.insertOne({ _id, orgId: new ObjectId(), type: 'video', name: 'v', source: { blobKey: 'aa/bb/x.mp4', filename: 'x.mp4' }, meta: {}, status: 'processing', progress: 0, error: null, tags: [], createdBy: new ObjectId(), createdAt: now, updatedAt: now, ...over } as any);
    return _id;
  };

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-rec-'));
    // A probe that reports an HEVC video (so it must be re-encoded) and an ffmpeg that is killed, like the kernel's out-of-memory killer would.
    const probe = path.join(dir, 'ffprobe'); fs.writeFileSync(probe, `#!/bin/sh\necho '{"format":{"duration":"10","format_name":"mov,mp4","bit_rate":"1000000"},"streams":[{"codec_type":"video","codec_name":"hevc","width":1920,"height":1080,"avg_frame_rate":"30/1","pix_fmt":"yuv420p"}]}'\n`, { mode: 0o755 });
    const ffmpeg = path.join(dir, 'ffmpeg'); fs.writeFileSync(ffmpeg, '#!/bin/sh\nkill -9 $$\n', { mode: 0o755 });
    fs.mkdirSync(path.join(dir, 'blobs/aa/bb'), { recursive: true }); fs.writeFileSync(path.join(dir, 'blobs/aa/bb/x.mp4'), 'not really a video');
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', FFMPEG_PATH: ffmpeg, FFPROBE_PATH: probe });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const events = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, events);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events, jobs, timelines, log: log as any };
    jobs.bind(ctx);
  });
  afterAll(async () => { await ctx?.d.db.dropDatabase(); await ctx?.d.client.close(); fs.rmSync(dir, { recursive: true, force: true }); });

  it('retries a conversion that was killed instead of leaving it stuck, then gives up after the limit', async () => {
    const id = await make({});
    await processAsset(ctx, String(id));
    let a = (await ctx.d.c.assets.findOne({ _id: id }))!;
    expect(a.status).toBe('processing'); expect(a.attempts).toBe(1);
    expect(a.error).toMatch(/Retrying, attempt 2 of 3/);
    expect(await jobsFor(id)).toBe(1); // the retry is queued
    await processAsset(ctx, String(id)); // attempt 2
    await processAsset(ctx, String(id)); // attempt 3: out of retries
    a = (await ctx.d.c.assets.findOne({ _id: id }))!;
    expect(a.status).toBe('failed'); expect(a.attempts).toBe(MAX_ATTEMPTS);
    expect(a.error).toMatch(/out of memory/i);
  });

  it('does nothing when another worker is actively processing the asset', async () => {
    const id = await make({ heartbeatAt: new Date(), attempts: 1 });
    await processAsset(ctx, String(id));
    const a = (await ctx.d.c.assets.findOne({ _id: id }))!;
    expect(a.attempts).toBe(1); expect(a.status).toBe('processing');
  });

  it('restarts an asset whose worker stopped reporting in, and fails one that has run out of attempts', async () => {
    const old = new Date(Date.now() - 10 * 60_000);
    const stuck = await make({ heartbeatAt: old, attempts: 1 });
    const hopeless = await make({ heartbeatAt: old, attempts: MAX_ATTEMPTS });
    const fresh = await make({ heartbeatAt: new Date(), attempts: 1 });
    const queued = await make({ heartbeatAt: null, updatedAt: old }); // enqueued long ago and never picked up
    expect(await recoverStuckAssets(ctx)).toBe(3);
    expect(await jobsFor(stuck)).toBe(1); expect(await jobsFor(queued)).toBe(1); expect(await jobsFor(fresh)).toBe(0);
    const h = (await ctx.d.c.assets.findOne({ _id: hopeless }))!;
    expect(h.status).toBe('failed'); expect(h.error).toMatch(/interrupted several times/);
  });

  it('fails a corrupt image straight away, without retrying', async () => {
    const id = await make({ type: 'image', source: { blobKey: 'aa/bb/x.mp4', filename: 'x.jpg' } });
    await processAsset(ctx, String(id));
    const a = (await ctx.d.c.assets.findOne({ _id: id }))!;
    expect(a.status).toBe('failed'); expect(a.attempts).toBe(1); expect(await jobsFor(id)).toBe(0);
  });
});
