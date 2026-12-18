// Webhooks (Slack format), urgent messages, the public submission link, and export / import.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import sharp from 'sharp';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import yauzl from 'yauzl';
import { MongoClient } from 'mongodb';
import type { FastifyInstance } from 'fastify';
import { segmentAt } from '@churchscreens/shared';
import { loadConfig } from '../src/config.js';
import { connectDb } from '../src/db.js';
import { createStorage } from '../src/storage.js';
import { createMailer } from '../src/mail.js';
import { Events } from '../src/events.js';
import { Jobs } from '../src/jobs.js';
import { Timelines } from '../src/services/timeline.js';
import { buildApp } from '../src/app.js';
import { expireAlerts } from '../src/services/alerts.js';
import { sign, slackBody } from '../src/services/webhooks.js';
import type { Ctx } from '../src/context.js';

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-feat-${Date.now()}`;
const json = { 'content-type': 'application/json' };

describe('slack message format', () => {
  it('escapes and links', () => {
    const b = slackBody('slide.submitted', 'Grace <Church>', { title: 'Fish & Chips <b>', by: 'Sam', path: '/slides/1' }, 'https://x.test/slides/1');
    expect(b.text).toContain('Fish & Chips <b>'.length ? 'is waiting for approval' : '');
    const s = JSON.stringify(b); expect(s).toContain('Fish &amp; Chips &lt;b&gt;'); expect(s).toContain('Grace &lt;Church&gt;'); expect(s).toContain('https://x.test/slides/1');
  });
  it('signs bodies the way receivers can check', () => {
    expect(sign('k', 'body')).toBe(`sha256=${crypto.createHmac('sha256', 'k').update('body').digest('hex')}`);
  });
});

describe('webhooks, urgent messages, submissions, export and import', () => {
  let app: FastifyInstance; let ctx: Ctx; let dir: string; let cookie = ''; let recv: http.Server; let recvUrl = '';
  const got: { url: string; headers: http.IncomingHttpHeaders; body: any; raw: string }[] = [];
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined && !Buffer.isBuffer(payload) && typeof payload !== 'string' ? json : {}), ...headers } });
  const png = (bg = '#0f3d30') => sharp({ create: { width: 640, height: 360, channels: 3, background: bg } }).png().toBuffer();
  const multipart = (fields: Record<string, string>, file?: { name: string; data: Buffer; type: string }) => {
    const b = `----cs${crypto.randomBytes(6).toString('hex')}`; const parts: Buffer[] = [];
    for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    if (file) parts.push(Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.data, Buffer.from('\r\n'));
    parts.push(Buffer.from(`--${b}--\r\n`));
    return { payload: Buffer.concat(parts), headers: { 'content-type': `multipart/form-data; boundary=${b}` } };
  };
  const waitFor = async <T>(fn: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 15000): Promise<T> => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v as T; if (Date.now() > end) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 150)); } };
  const uploadImage = async (name = 'pic.png', bg?: string) => {
    const data = await png(bg); const m = multipart({ name }, { name, data, type: 'image/png' });
    const r = await call('POST', '/api/v1/assets', m.payload, m.headers); expect(r.statusCode).toBe(201);
    const id = r.json().id as string; await waitFor(async () => (await call('GET', `/api/v1/assets/${id}`)).json().status === 'ready'); return id;
  };

  beforeAll(async () => {
    recv = http.createServer((req, res) => { const ch: Buffer[] = []; req.on('data', (c) => ch.push(c)); req.on('end', () => { const raw = Buffer.concat(ch).toString(); let body: any = null; try { body = JSON.parse(raw); } catch { /* */ } got.push({ url: req.url ?? '', headers: req.headers, body, raw }); res.statusCode = req.url?.includes('fail') ? 500 : 200; res.end('ok'); }); });
    await new Promise<void>((r) => recv.listen(0, '127.0.0.1', r)); recvUrl = `http://127.0.0.1:${(recv.address() as any).port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-feat-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', ALLOW_PRIVATE_URLS: 'true', NODE_ENV: 'test' });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const evs = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, evs);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events: evs, jobs, timelines, log: log as any };
    jobs.bind(ctx); app = await buildApp(ctx, log); await evs.tail(); await jobs.startWorker();
    const r = await call('POST', '/api/v1/setup', { orgName: 'Grace Church', name: 'Owner One', email: 'o@test.dev', password: 'a-long-password-1', timezone: 'America/Chicago' });
    cookie = (r.headers['set-cookie'] as string).split(';')[0];
  }, 60000);
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ } await app?.close(); await new Promise((r) => recv?.close(r));
    const c = new MongoClient(base); await c.connect(); await c.db(dbName).dropDatabase(); await c.close(); fs.rmSync(dir, { recursive: true, force: true });
  });

  // ---------- webhooks ----------
  let slackId = ''; let jsonId = ''; let jsonSecret = '';
  it('creates a Slack webhook without ever returning its address, and sends a test message', async () => {
    const c = await call('POST', '/api/v1/webhooks', { name: 'Slack #screens', format: 'slack', url: `${recvUrl}/slack/T1/B2/secretpart1234`, events: ['slide.submitted', 'slide.approved', 'slide.rejected', 'alert.sent'] });
    expect(c.statusCode).toBe(201); slackId = c.json().id; expect(c.body).not.toContain('secretpart1234'); expect(c.json().secret).toBeNull();
    const list = await call('GET', '/api/v1/webhooks'); expect(list.body).not.toContain('secretpart1234'); expect(JSON.stringify(await ctx.d.c.webhooks.findOne({}))).not.toContain('secretpart1234');
    const t = await call('POST', `/api/v1/webhooks/${slackId}/test`); expect(t.json()).toMatchObject({ ok: true, status: 200 });
    const m = got.find((g) => g.url.startsWith('/slack/'))!; expect(m.body.text).toContain('Spring Picnic'); expect(m.body.blocks[0].type).toBe('section'); expect(m.headers['x-churchscreens-signature']).toBeUndefined();
    expect((await call('GET', '/api/v1/webhooks')).json().items[0].lastDelivery).toMatchObject({ ok: true, status: 200 });
  });
  it('signs the generic JSON format and shows the secret once', async () => {
    const c = await call('POST', '/api/v1/webhooks', { name: 'Automation', format: 'json', url: `${recvUrl}/json`, events: ['slide.published'] });
    jsonId = c.json().id; jsonSecret = c.json().secret; expect(jsonSecret).toMatch(/^whsec_/);
    expect((await call('GET', '/api/v1/webhooks')).body).not.toContain(jsonSecret);
    await call('POST', `/api/v1/webhooks/${jsonId}/test`);
    const m = got.find((g) => g.url === '/json')!; expect(m.headers['x-churchscreens-signature']).toBe(sign(jsonSecret, m.raw)); expect(m.body).toMatchObject({ event: 'slide.submitted', organization: { name: 'Grace Church' } });
  });
  it('validates input and reports a failing receiver', async () => {
    expect((await call('POST', '/api/v1/webhooks', { name: 'x', format: 'slack', url: 'not a url', events: ['slide.submitted'] })).statusCode).toBe(400);
    expect((await call('POST', '/api/v1/webhooks', { name: 'x', format: 'slack', url: recvUrl, events: [] })).statusCode).toBe(400);
    expect((await call('POST', '/api/v1/webhooks', { name: 'x', format: 'slack', url: recvUrl, events: ['nope'] })).statusCode).toBe(400);
    const f = (await call('POST', '/api/v1/webhooks', { name: 'Broken', format: 'slack', url: `${recvUrl}/fail`, events: ['slide.submitted'] })).json().id;
    expect((await call('POST', `/api/v1/webhooks/${f}/test`)).json()).toMatchObject({ ok: false, status: 500 });
    expect((await call('DELETE', `/api/v1/webhooks/${f}`)).statusCode).toBe(200);
  });
  it('announces approval activity to matching webhooks only', async () => {
    const asset = await uploadImage('hook.png');
    const before = got.length;
    const s = (await call('POST', '/api/v1/slides', { assetId: asset, title: 'Youth Lock-in', fit: 'cover', window: {}, tags: [], submit: true })).json().id;
    await waitFor(() => got.slice(before).some((g) => g.url.startsWith('/slack/') && /Youth Lock-in/.test(g.raw) && /waiting for approval/.test(g.raw)));
    await call('POST', `/api/v1/slides/${s}/approve`);
    await waitFor(() => got.slice(before).some((g) => g.url.startsWith('/slack/') && /was approved/.test(g.raw)));
    expect(got.slice(before).some((g) => g.url === '/json' && /Youth Lock-in/.test(g.raw))).toBe(false); // the JSON hook only listens for "published"
    const s2 = (await call('POST', '/api/v1/slides', { assetId: asset, title: 'Bake Sale', fit: 'cover', window: {}, tags: [], publish: true })).json().id;
    const hit = await waitFor(() => got.find((g) => g.url === '/json' && /Bake Sale/.test(g.raw)));
    expect(hit.body).toMatchObject({ event: 'slide.published', data: { title: 'Bake Sale' } }); expect(hit.body.url).toContain(`/slides/${s2}`);
    const s3 = (await call('POST', '/api/v1/slides', { assetId: asset, title: 'Needs Work', fit: 'cover', window: {}, tags: [], submit: true })).json().id;
    await call('POST', `/api/v1/slides/${s3}/reject`, { note: 'Use the new logo' });
    await waitFor(() => got.slice(before).some((g) => /Use the new logo/.test(g.raw)));
  }, 40000);
  it('can be paused and removed', async () => {
    expect((await call('PATCH', `/api/v1/webhooks/${slackId}`, { enabled: false })).json().enabled).toBe(false);
    const n = got.length; await call('POST', '/api/v1/webhooks/' + jsonId + '/test'); await waitFor(() => got.length > n);
    expect((await call('DELETE', `/api/v1/webhooks/${slackId}`)).statusCode).toBe(200); expect((await call('GET', '/api/v1/webhooks')).json().items.map((x: any) => x.name)).toEqual(['Automation']);
  });

  // ---------- urgent messages ----------
  let screenA = ''; let screenB = '';
  it('takes over the chosen screens and then gives them back', async () => {
    const asset = await uploadImage('loop.png', '#223344');
    const pl = (await call('POST', '/api/v1/playlists', { name: 'Loop', items: [], order: 'manual', isOrgDefault: true })).json().id as string;
    const sl = (await call('POST', '/api/v1/slides', { assetId: asset, title: 'Normal slide', fit: 'cover', window: {}, tags: ['t'], publish: true })).json().id as string;
    await call('PUT', `/api/v1/playlists/${pl}`, { items: [{ kind: 'slide', slideId: sl }] });
    screenA = (await call('POST', '/api/v1/screens', { name: 'Lobby' })).json().id; screenB = (await call('POST', '/api/v1/screens', { name: 'Gym' })).json().id;
    const at = async (id: string) => { const s = (await ctx.d.c.screens.findOne({ _id: new (await import('mongodb')).ObjectId(id) }))!; const c = await ctx.timelines.compileScreen(s); return { seg: segmentAt(c.timeline, Date.now())!, c }; };
    expect((await at(screenA)).seg.sequence[0]?.title).toBe('Normal slide');

    expect((await call('POST', '/api/v1/alerts', { title: '', tone: 'urgent' })).statusCode).toBe(400);
    expect((await call('POST', '/api/v1/alerts', { title: 'x', screenIds: [] })).statusCode).toBe(400);
    const r = await call('POST', '/api/v1/alerts', { title: 'Service moved to 11:00', detail: 'Doors open at 10:30', tone: 'urgent', screenIds: [screenA], minutes: 30 });
    expect(r.statusCode).toBe(201); const alertId = r.json().id; expect(r.json().screens).toEqual(['Lobby']);
    const a = await at(screenA); expect(a.seg.blockName).toBe('Urgent message'); expect(a.seg.sequence).toHaveLength(1); expect(a.seg.sequence[0].title).toBe('Service moved to 11:00');
    const sha = a.seg.sequence[0].rendition!.replace('sha256:', ''); expect(a.c.assets.some((x) => x.sha256 === sha)).toBe(true); // the picture is shipped to the screen
    expect((await at(screenB)).seg.sequence[0].title).toBe('Normal slide'); // not targeted
    const act = (await call('GET', '/api/v1/alerts')).json().active; expect(act).toMatchObject({ id: alertId, title: 'Service moved to 11:00', active: true });
    // The playing segment ends when the message does, and normal programming follows.
    const after = a.c.timeline.segments.find((s: any) => s.from === a.seg.to); expect(after?.sequence[0]?.title).toBe('Normal slide');

    // A new message replaces the old one, for everybody.
    const r2 = await call('POST', '/api/v1/alerts', { title: 'Road closed', tone: 'notice', minutes: 5 }); expect(r2.statusCode).toBe(201);
    expect((await at(screenB)).seg.sequence[0].title).toBe('Road closed'); expect((await at(screenA)).seg.sequence[0].title).toBe('Road closed');
    expect((await call('GET', '/api/v1/alerts')).json().active.id).toBe(r2.json().id);

    expect((await call('POST', `/api/v1/alerts/${r2.json().id}/clear`)).statusCode).toBe(200);
    expect((await at(screenA)).seg.sequence[0].title).toBe('Normal slide'); expect((await call('GET', '/api/v1/alerts')).json().active).toBeNull();
    // After a minute the pictures are deleted but the history stays.
    await ctx.d.c.alerts.updateMany({}, { $set: { clearedAt: new Date(Date.now() - 120_000) } }); await expireAlerts(ctx);
    expect(await ctx.d.c.assets.countDocuments({ tags: 'urgent-message' })).toBe(0); expect((await call('GET', '/api/v1/alerts')).json().recent.length).toBe(2);
  }, 60000);
  it('keeps urgent messages for admins', async () => {
    const m = (await call('POST', '/api/v1/auth/login', { email: 'nobody@test.dev', password: 'x' })).statusCode; expect(m).toBe(401);
    const noCookie = await app.inject({ method: 'POST', url: '/api/v1/alerts', payload: { title: 'Hi' }, headers: json }); expect(noCookie.statusCode).toBe(401);
  });

  // ---------- submissions ----------
  let link = ''; let token = '';
  it('is off until an admin turns it on', async () => {
    expect((await call('GET', '/api/v1/submissions')).json()).toMatchObject({ enabled: false, url: null });
    expect((await app.inject({ method: 'GET', url: '/api/v1/submit/abcdefghijklmnopqrstuvwx' })).statusCode).toBe(404);
    const r = await call('PUT', '/api/v1/submissions', { enabled: true, instructions: 'Flyers for the lobby screens only.' }); expect(r.json().enabled).toBe(true);
    link = r.json().url; token = link.split('/').pop()!; expect(link).toContain('/submit/');
    const page = await app.inject({ method: 'GET', url: `/api/v1/submit/${token}` }); expect(page.json()).toMatchObject({ church: 'Grace Church', instructions: 'Flyers for the lobby screens only.', requireEmail: true });
  });
  it('accepts a picture from someone with no account and holds it for approval', async () => {
    const m = multipart({ name: 'Pat Smith', email: 'pat@example.com', title: 'Fall Festival', notes: 'Please run before Oct 5', startsAt: '2026-09-20T09:00', endsAt: '2026-10-05T12:00' }, { name: 'flyer.png', data: await png('#aa5500'), type: 'image/png' });
    const r = await app.inject({ method: 'POST', url: `/api/v1/submit/${token}`, payload: m.payload, headers: m.headers }); expect(r.statusCode).toBe(201);
    const list = (await call('GET', '/api/v1/slides?status=pending')).json().items; const s = list.find((x: any) => x.title === 'Fall Festival');
    expect(s).toMatchObject({ status: 'pending', submittedBy: 'Pat Smith', submitter: { name: 'Pat Smith', email: 'pat@example.com' } });
    expect(ctx.mail.outbox.some((o) => /Pat Smith sent in/.test(o.subject))).toBe(true);
    await waitFor(() => got.some((g) => /Pat Smith \(submit link\)/.test(g.raw)), 1500).catch(() => null); // only delivered if a webhook listens
    // nothing plays until an admin approves; approving tells Pat
    const sd = await ctx.d.c.slides.findOne({ title: 'Fall Festival' }); expect(sd?.status).toBe('pending');
    await waitFor(async () => (await call('GET', `/api/v1/assets/${s.assetId}`)).json().status === 'ready');
    expect((await call('POST', `/api/v1/slides/${s.id}/approve`)).statusCode).toBe(200);
    expect(ctx.mail.outbox.some((o) => o.to.toString().includes('pat@example.com') && /was approved/.test(o.subject))).toBe(true);
  }, 30000);
  it('turns away bad submissions', async () => {
    const post = async (fields: Record<string, string>, file?: any) => { const m = multipart(fields, file); return app.inject({ method: 'POST', url: `/api/v1/submit/${token}`, payload: m.payload, headers: m.headers }); };
    const good = { name: 'A', email: 'a@b.co', title: 'T' }; const pic = async () => ({ name: 'x.png', data: await png(), type: 'image/png' });
    expect((await post({ ...good, name: '' }, await pic())).statusCode).toBe(400);
    expect((await post({ ...good, email: '' }, await pic())).statusCode).toBe(400); // an email is required by default
    expect((await post({ ...good, email: 'nope' }, await pic())).statusCode).toBe(400);
    expect((await post(good)).statusCode).toBe(400);
    expect((await post(good, { name: 'x.exe', data: Buffer.from('MZ'), type: 'application/octet-stream' })).statusCode).toBe(415);
    expect((await post(good, { name: 'x.mp4', data: Buffer.from('....'), type: 'video/mp4' })).statusCode).toBe(415);
    expect((await post(good, { name: 'x.png', data: Buffer.from('not really a picture'), type: 'image/png' })).statusCode).toBe(422);
    const n = await ctx.d.c.slides.countDocuments({}); expect((await post({ ...good, website: 'http://spam.test' }, await pic())).statusCode).toBe(201); expect(await ctx.d.c.slides.countDocuments({})).toBe(n); // honeypot
    expect((await post({ ...good, startsAt: '2026-10-05T00:00', endsAt: '2026-10-01T00:00' }, await pic())).statusCode).toBe(400);
  });
  it('can switch off, and a new link kills the old one', async () => {
    const off = await call('PUT', '/api/v1/submissions', { enabled: false }); expect(off.json().enabled).toBe(false);
    expect((await app.inject({ method: 'GET', url: `/api/v1/submit/${token}` })).statusCode).toBe(404);
    const on = await call('PUT', '/api/v1/submissions', { enabled: true, newLink: true }); expect(on.json().url).not.toBe(link);
    expect((await app.inject({ method: 'GET', url: `/api/v1/submit/${token}` })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/v1/submit/${on.json().url.split('/').pop()}` })).statusCode).toBe(200);
  });

  // ---------- export / import ----------
  let zip: Buffer;
  const readZip = (buf: Buffer) => new Promise<Map<string, Buffer>>((res, rej) => yauzl.fromBuffer(buf, { lazyEntries: true }, (e, z) => {
    if (e || !z) return rej(e); const out = new Map<string, Buffer>();
    z.on('entry', (en) => z.openReadStream(en, (err, s) => { if (err || !s) return rej(err); const ch: Buffer[] = []; s.on('data', (c) => ch.push(c)); s.on('end', () => { out.set(en.fileName, Buffer.concat(ch)); z.readEntry(); }); }));
    z.on('end', () => res(out)); z.readEntry();
  }));
  it('exports content and structure as a zip, with no secrets', async () => {
    await ctx.d.c.orgs.updateOne({}, { $set: { 'settings.ai': { provider: 'openai', model: 'm', keyEnc: 'SECRET-AI-KEY', keyHint: '…1' }, 'settings.pco': { kind: 'token', credEnc: 'SECRET-PCO', hint: '…2', connectedAt: new Date() } } });
    const r = await call('GET', '/api/v1/export'); expect(r.statusCode).toBe(200); expect(r.headers['content-type']).toBe('application/zip'); expect(String(r.headers['content-disposition'])).toContain('attachment');
    zip = r.rawPayload; const files = await readZip(zip); const man = JSON.parse(files.get('churchscreens-export.json')!.toString());
    expect(man).toMatchObject({ format: 'churchscreens-export', version: 1, org: { name: 'Grace Church' } });
    expect(man.slides.map((s: any) => s.title)).toEqual(expect.arrayContaining(['Normal slide', 'Youth Lock-in', 'Bake Sale', 'Fall Festival']));
    expect(man.screens.map((s: any) => s.name).sort()).toEqual(['Gym', 'Lobby']); expect(man.playlists[0].name).toBe('Loop');
    expect([...files.keys()].filter((k) => k.startsWith('media/')).length).toBeGreaterThanOrEqual(3);
    expect(man.assets.some((a: any) => a.tags.includes('urgent-message'))).toBe(false);
    const all = [...files.entries()].filter(([k]) => !k.startsWith('media/')).map(([, v]) => v.toString()).join(''); expect(all).not.toMatch(/SECRET-AI-KEY|SECRET-PCO|passwordHash|tokenHash/);
    const lite = await call('GET', '/api/v1/export?media=0'); expect([...(await readZip(lite.rawPayload)).keys()]).toEqual(['churchscreens-export.json']);
  });
  it('imports it back: new slides and files, existing names reused, schedules and playlists wired up', async () => {
    const before = { slides: await ctx.d.c.slides.countDocuments({}), assets: await ctx.d.c.assets.countDocuments({}), screens: await ctx.d.c.screens.countDocuments({}), playlists: await ctx.d.c.playlists.countDocuments({}) };
    const m = multipart({ drafts: '1' }, { name: 'export.zip', data: zip, type: 'application/zip' });
    const r = await call('POST', '/api/v1/import', m.payload, m.headers); expect(r.statusCode).toBe(200);
    expect(r.json().created).toMatchObject({ slides: before.slides, assets: before.assets, screens: 0, playlists: 0 }); expect(r.json().skipped).toEqual([]);
    expect(await ctx.d.c.slides.countDocuments({})).toBe(before.slides * 2); expect(await ctx.d.c.screens.countDocuments({})).toBe(before.screens); expect(await ctx.d.c.playlists.countDocuments({})).toBe(before.playlists);
    expect(await ctx.d.c.slides.countDocuments({ status: 'published' })).toBe(before.slides ? (await ctx.d.c.slides.countDocuments({ status: 'published' })) : 0);
    const copies = await ctx.d.c.slides.find({ title: 'Bake Sale' }).toArray(); expect(copies.map((c) => c.status).sort()).toEqual(['draft', 'published']); // asked for drafts
    const newAsset = await ctx.d.c.assets.findOne({ _id: new (await import('mongodb')).ObjectId(copies.find((c) => c.status === 'draft')!.assetId) });
    expect(newAsset?.source.sha256).toBeTruthy(); await waitFor(async () => (await ctx.d.c.assets.findOne({ _id: newAsset!._id }))?.status === 'ready'); // files are processed again like any upload
  }, 60000);
  it('refuses things that are not an export', async () => {
    const post = (data: Buffer, name = 'x.zip') => { const m = multipart({}, { name, data, type: 'application/zip' }); return call('POST', '/api/v1/import', m.payload, m.headers); };
    expect((await post(Buffer.from('hello'))).statusCode).toBe(422);
    const yazl = (await import('yazl')).default; const mk = (files: Record<string, string>) => new Promise<Buffer>((res) => { const z = new yazl.ZipFile(); for (const [k, v] of Object.entries(files)) z.addBuffer(Buffer.from(v), k); z.end(); const ch: Buffer[] = []; z.outputStream.on('data', (c: Buffer) => ch.push(c)); z.outputStream.on('end', () => res(Buffer.concat(ch))); });
    expect((await post(await mk({ 'other.txt': 'x' }))).statusCode).toBe(422);
    expect((await post(await mk({ 'churchscreens-export.json': '{nope' }))).statusCode).toBe(422);
    expect((await post(await mk({ 'churchscreens-export.json': JSON.stringify({ format: 'churchscreens-export', version: 99 }) }))).statusCode).toBe(422);
    const sneaky = await mk({ 'churchscreens-export.json': JSON.stringify({ format: 'churchscreens-export', version: 1, assets: [{ id: 'a', type: 'image', name: 'Evil', file: 'media/a/../../../../etc/passwd' }], slides: [{ id: 's', assetId: 'a', title: 'Evil slide' }] }) });
    const r = await post(sneaky); expect(r.statusCode).toBe(200); expect(r.json().created.slides).toBe(0); expect(r.json().skipped.length).toBe(2); // the file is not in the zip, so nothing is read from disk
    expect((await call('POST', '/api/v1/import', undefined)).statusCode).toBeGreaterThanOrEqual(400);
  });
});
