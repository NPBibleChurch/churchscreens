// End-to-end API tests against a throwaway MongoDB database. Skipped when no MongoDB is reachable.
// TEST_MONGO_URL defaults to the dev container (docker run -p 27117:27017 mongo:7).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import sharp from 'sharp';
import { writePsd } from 'ag-psd';
import { MongoClient } from 'mongodb';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config.js';
import { connectDb } from '../src/db.js';
import { createStorage } from '../src/storage.js';
import { createMailer } from '../src/mail.js';
import { Events } from '../src/events.js';
import { Jobs } from '../src/jobs.js';
import { Timelines } from '../src/services/timeline.js';
import { buildApp } from '../src/app.js';
import type { Ctx } from '../src/context.js';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-${Date.now()}`;
let reachable = false;
try { const c = new MongoClient(base, { serverSelectionTimeoutMS: 1500 }); await c.connect(); await c.close(); reachable = true; } catch { /* skip */ }

describe.skipIf(!reachable)('server API', () => {
  let app: FastifyInstance; let ctx: Ctx; let cookie = ''; let dir: string;
  const json = { 'content-type': 'application/json' };
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined && !(payload instanceof Buffer) ? json : {}), ...headers } });

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-test-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), PUBLIC_URL: 'http://localhost:8080', STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', NODE_ENV: 'test' } as any);
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const events = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, events);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events, jobs, timelines, log: log as any };
    jobs.bind(ctx);
    app = await buildApp(ctx, log);
    await events.tail(); await jobs.startWorker();
  });
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ }
    await app?.close();
    const c = new MongoClient(base); await c.connect(); await c.db(dbName).dropDatabase(); await c.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('needs setup, then creates the owner and signs in', async () => {
    expect((await call('GET', '/api/v1/setup/status')).json()).toMatchObject({ needsSetup: true, selfHosted: true });
    expect((await call('GET', '/api/v1/slides')).statusCode).toBe(401);
    const r = await call('POST', '/api/v1/setup', { orgName: 'Test Church', name: 'Owner', email: 'o@test.dev', password: 'a-long-password-1', timezone: 'America/Chicago' });
    expect(r.statusCode).toBe(200);
    cookie = (r.headers['set-cookie'] as string).split(';')[0];
    expect((await call('GET', '/api/v1/setup/status')).json().needsSetup).toBe(false);
    expect((await call('POST', '/api/v1/setup', { orgName: 'Another', name: 'X', email: 'x@test.dev', password: 'a-long-password-1' })).statusCode).toBe(409);
    expect((await call('POST', '/api/v1/auth/login', { email: 'o@test.dev', password: 'wrong' })).statusCode).toBe(401);
  });

  let assetId = ''; let slideId = ''; let playlistId = '';
  it('uploads an image over tus and processes it in the worker', async () => {
    const png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#0f3d30' } }).png().toBuffer();
    const meta = `filename ${Buffer.from('hello.png').toString('base64')},filetype ${Buffer.from('image/png').toString('base64')}`;
    const create = await call('POST', '/api/v1/uploads', undefined, { 'tus-resumable': '1.0.0', 'upload-length': String(png.length), 'upload-metadata': meta });
    expect(create.statusCode).toBe(201);
    const patch = await call('PATCH', create.headers.location as string, png, { 'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
    expect(patch.statusCode).toBe(204);
    assetId = patch.headers['upload-asset-id'] as string; expect(assetId).toBeTruthy();
    for (let i = 0; i < 40; i++) { const a = (await call('GET', `/api/v1/assets/${assetId}`)).json(); if (a.status === 'ready') { expect(a.meta.width).toBe(640); return; } if (a.status === 'failed') throw new Error(a.error); await new Promise((r) => setTimeout(r, 500)); }
    throw new Error('asset never became ready');
  });

  it('makes a 1920x1080 hd variant for images larger than HD', async () => {
    const png = await sharp({ create: { width: 2880, height: 1620, channels: 3, background: '#123456' } }).png().toBuffer();
    const meta = `filename ${Buffer.from('big.png').toString('base64')},filetype ${Buffer.from('image/png').toString('base64')}`;
    const create = await call('POST', '/api/v1/uploads', undefined, { 'tus-resumable': '1.0.0', 'upload-length': String(png.length), 'upload-metadata': meta });
    const patch = await call('PATCH', create.headers.location as string, png, { 'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
    const id = patch.headers['upload-asset-id'] as string;
    for (let i = 0; i < 40; i++) { const a = (await call('GET', `/api/v1/assets/${id}`)).json(); if (a.status === 'ready') break; await new Promise((r) => setTimeout(r, 250)); }
    const rs = (await call('GET', `/api/v1/assets/${id}/renditions`)).json();
    const pb = rs.filter((r: any) => r.kind === 'playback');
    expect(pb.find((r: any) => !r.variant).width).toBe(2880);
    expect(pb.find((r: any) => r.variant === 'hd')).toMatchObject({ width: 1920, height: 1080 });
    // the small image from the first test has no hd variant
    const small = (await call('GET', `/api/v1/assets/${assetId}/renditions`)).json();
    expect(small.some((r: any) => r.variant === 'hd')).toBe(false);
  });

  async function tusUpload(bytes: Buffer, filename: string, filetype: string) {
    const meta = `filename ${Buffer.from(filename).toString('base64')},filetype ${Buffer.from(filetype).toString('base64')}`;
    const create = await call('POST', '/api/v1/uploads', undefined, { 'tus-resumable': '1.0.0', 'upload-length': String(bytes.length), 'upload-metadata': meta });
    return call('PATCH', create.headers.location as string, bytes, { 'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
  }

  it('accepts a Photoshop file and plays its flattened composite', async () => {
    const w = 320; const h = 180; const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { data[i * 4] = 200; data[i * 4 + 1] = 30; data[i * 4 + 2] = 60; data[i * 4 + 3] = 255; }
    const psd = Buffer.from(writePsd({ width: w, height: h, imageData: { width: w, height: h, data } as any } as any));
    const res = await tusUpload(psd, 'banner.psd', '');
    expect(res.statusCode).toBeLessThan(300);
    const id = res.headers['upload-asset-id'] as string;
    for (let i = 0; i < 40; i++) { const a = (await call('GET', `/api/v1/assets/${id}`)).json(); if (a.status === 'ready') break; if (a.status === 'failed') throw new Error(a.error); await new Promise((r) => setTimeout(r, 250)); }
    const rs = (await call('GET', `/api/v1/assets/${id}/renditions`)).json();
    expect(rs.find((r: any) => r.kind === 'original').mime).toBe('image/vnd.adobe.photoshop');
    const pb = rs.find((r: any) => r.kind === 'playback');
    expect(pb).toMatchObject({ width: 320, height: 180, mime: 'image/jpeg' });
    const img = await sharp(Buffer.from((await app.inject({ method: 'GET', url: pb.url })).rawPayload)).raw().toBuffer({ resolveWithObject: true });
    expect(Math.abs(img.data[0] - 200)).toBeLessThan(12);
    // a file that only claims to be a PSD is refused
    expect((await tusUpload(Buffer.from('not really a psd'), 'fake.psd', '')).statusCode).toBeGreaterThanOrEqual(400);
  });

  it('rejects SVG uploads and never stores a client-declared content type', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
    const res = await tusUpload(svg, 'evil.png', 'image/svg+xml');
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    // A real PNG declared as text/html is stored with the sniffed type, so /blob serves it as image/png.
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#abcdef' } }).png().toBuffer();
    const ok = await tusUpload(png, 'pic.png', 'text/html');
    const id = ok.headers['upload-asset-id'] as string;
    const orig = (await call('GET', `/api/v1/assets/${id}/renditions`)).json().find((r: any) => r.kind === 'original');
    expect(orig.mime).toBe('image/png');
  });

  it('serves blobs with nosniff and a sandbox CSP, and as a download when the type is not on the allowlist', async () => {
    const rs = (await call('GET', `/api/v1/assets/${assetId}/renditions`)).json();
    const r = rs.find((x: any) => x.kind === 'original');
    const res = await app.inject({ method: 'GET', url: r.url });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(String(res.headers['content-security-policy'])).toContain('sandbox');
    // Simulate a row stored before this fix with a dangerous declared type.
    await ctx.d.c.renditions.updateOne({ sha256: r.sha256 }, { $set: { mime: 'text/html' } });
    const bad = await app.inject({ method: 'GET', url: r.url });
    expect(bad.headers['content-type']).toContain('application/octet-stream');
    expect(String(bad.headers['content-disposition'])).toContain('attachment');
  });

  it('creates, publishes and lists a slide and a playlist', async () => {
    const s = await call('POST', '/api/v1/slides', { assetId, title: 'Welcome', tags: ['lobby'] }); expect(s.statusCode).toBe(201);
    slideId = s.json().id; expect(s.json().status).toBe('draft');
    expect((await call('POST', `/api/v1/slides/${slideId}/publish`)).statusCode).toBe(200);
    const live = (await call('GET', '/api/v1/slides?status=live')).json(); expect(JSON.stringify(live)).toContain('Welcome');
    const p = await call('POST', '/api/v1/playlists', { name: 'Loop', items: [{ kind: 'slide', slideId }], isOrgDefault: true }); expect(p.statusCode).toBeLessThan(300);
    playlistId = p.json().id;
    const prev = await call('GET', `/api/v1/playlists/${playlistId}/preview`); expect(prev.statusCode).toBe(200);
  });

  let token = ''; let screenId = '';
  it('pairs a device, serves a manifest with ETag/304, and takes heartbeats', async () => {
    const nonce = 'n'.repeat(32);
    const start = (await app.inject({ method: 'POST', url: '/device/v1/pair/start', payload: { platform: 'macos', nonce, capabilities: [] } })).json();
    expect(start.code).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{3}$/);
    expect((await app.inject({ method: 'GET', url: `/device/v1/pair/poll?nonce=${nonce}` })).statusCode).toBe(202);
    const claimed = await call('POST', '/api/v1/screens/pair', { code: start.code, screen: { name: 'Lobby' } }); expect(claimed.statusCode).toBe(200); screenId = claimed.json().id;
    const polled = (await app.inject({ method: 'GET', url: `/device/v1/pair/poll?nonce=${nonce}` })).json();
    expect(polled.status).toBe('paired'); token = polled.token; expect(token.startsWith('csdev_')).toBe(true);

    expect((await app.inject({ method: 'GET', url: '/device/v1/manifest' })).statusCode).toBe(401);
    const auth = { authorization: `Bearer ${token}` };
    const m = await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth }); expect(m.statusCode).toBe(200);
    const body = m.json(); expect(body.screen.name).toBe('Lobby'); expect(body.timeline.segments.length).toBeGreaterThan(0);
    expect(body.timeline.segments[0].sequence[0].title).toBe('Welcome'); expect(body.assets.length).toBeGreaterThan(0);
    expect((await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: { ...auth, 'if-none-match': m.headers.etag as string } })).statusCode).toBe(304);

    // The signed asset URL serves the exact bytes, and a tampered signature does not.
    const u = new URL(body.assets[0].url); expect((await app.inject({ method: 'GET', url: u.pathname + u.search })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: u.pathname + u.search.replace(/sig=.{4}/, 'sig=AAAA') })).statusCode).toBe(401);

    expect((await app.inject({ method: 'POST', url: '/device/v1/heartbeat', headers: auth, payload: { agentVersion: '1.0.0', nowPlaying: { slideId, title: 'Welcome', playlist: 'Loop' } } })).json().ok).toBe(true);
    const screens = (await call('GET', '/api/v1/screens')).json(); const s = (Array.isArray(screens) ? screens : screens.items).find((x: any) => x.id === screenId);
    expect(s.status).toBe('online');
  });

  it('pauses a live slide so screens skip it, and resumes it', async () => {
    const auth = { authorization: `Bearer ${token}` };
    expect((await call('POST', `/api/v1/slides/${slideId}/pause`)).statusCode).toBe(200);
    expect((await call('GET', `/api/v1/slides/${slideId}`)).json().statuses).toEqual(['paused']);
    let m = '';
    for (let i = 0; i < 20; i++) { m = (await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth })).body; if (!m.includes('"Welcome"')) break; await new Promise((r) => setTimeout(r, 250)); }
    expect(m).not.toContain('"Welcome"');
    expect((await call('POST', `/api/v1/slides/${slideId}/resume`)).statusCode).toBe(200);
    expect((await call('GET', `/api/v1/slides/${slideId}`)).json().statuses).toEqual(['live']);
    for (let i = 0; i < 20; i++) { m = (await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth })).body; if (m.includes('"Welcome"')) break; await new Promise((r) => setTimeout(r, 250)); }
    expect(m).toContain('"Welcome"');
  });

  it('changes the manifest ETag when the schedule changes, and revokes the device on unpair', async () => {
    const auth = { authorization: `Bearer ${token}` };
    const before = (await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth })).headers.etag;
    await call('PATCH', `/api/v1/slides/${slideId}`, { title: 'Welcome (edited)' });
    let after = await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth });
    for (let i = 0; i < 20 && after.headers.etag === before; i++) { await new Promise((r) => setTimeout(r, 250)); after = await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth }); }
    expect(after.headers.etag).not.toBe(before);
    expect(after.json().timeline.segments[0].sequence[0].title).toBe('Welcome (edited)');
    expect((await call('DELETE', `/api/v1/screens/${screenId}`)).statusCode).toBeLessThan(300);
    expect((await app.inject({ method: 'GET', url: '/device/v1/manifest', headers: auth })).statusCode).toBe(401);
  });

  it('refuses a personal API token with a bad prefix and accepts a valid one', async () => {
    const t = await call('POST', '/api/v1/tokens', { name: 'ci' }); expect(t.statusCode).toBeLessThan(300);
    const raw = t.json().token as string; expect(raw.startsWith('cspat_')).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/v1/slides', headers: { authorization: `Bearer ${raw}` } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/slides', headers: { authorization: 'Bearer cspat_nope' } })).statusCode).toBe(401);
  });
});
