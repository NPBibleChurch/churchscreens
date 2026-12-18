// AI assist (provider settings, request shaping, image suggestions) and the weekly digest.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import sharp from 'sharp';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { DateTime } from 'luxon';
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
import { buildRequest, extractText, parseJsonReply, encryptSecret, decryptSecret } from '../src/services/ai.js';
import { isDigestDue, lastScheduled, runDigests } from '../src/services/digest.js';
import type { Ctx } from '../src/context.js';

describe('AI request shaping', () => {
  const img = { mime: 'image/jpeg', base64: 'QUJD' };
  it('builds an Anthropic request', () => {
    const r = buildRequest({ provider: 'anthropic', model: 'claude-x', apiKey: 'k' }, { system: 'S', prompt: 'P', image: img });
    expect(r.url).toBe('https://api.anthropic.com/v1/messages');
    expect(r.headers).toMatchObject({ 'x-api-key': 'k', 'anthropic-version': '2023-06-01' });
    expect((r.body as any).messages[0].content[0]).toMatchObject({ type: 'image', source: { media_type: 'image/jpeg', data: 'QUJD' } });
  });
  it('builds an OpenAI request with JSON mode, and a compatible one without it', () => {
    const o = buildRequest({ provider: 'openai', model: 'gpt-x', apiKey: 'k' }, { system: 'S', prompt: 'P', image: img });
    expect(o.url).toBe('https://api.openai.com/v1/chat/completions'); expect(o.headers.authorization).toBe('Bearer k');
    expect((o.body as any).response_format).toEqual({ type: 'json_object' });
    expect((o.body as any).messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,QUJD');
    const c = buildRequest({ provider: 'compatible', model: 'llava', baseUrl: 'http://localhost:11434/v1/', apiKey: null }, { system: 'S', prompt: 'P' });
    expect(c.url).toBe('http://localhost:11434/v1/chat/completions'); expect(c.headers.authorization).toBeUndefined(); expect((c.body as any).response_format).toBeUndefined();
  });
  it('builds a Gemini request that keeps the key out of the URL', () => {
    const g = buildRequest({ provider: 'google', model: 'gemini-x', apiKey: 'k' }, { system: 'S', prompt: 'P', image: img });
    expect(g.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent'); expect(g.url).not.toContain('k=');
    expect(g.headers['x-goog-api-key']).toBe('k'); expect((g.body as any).contents[0].parts[0]).toMatchObject({ inline_data: { mime_type: 'image/jpeg' } });
  });
  it('needs a base URL for a compatible provider', () => {
    expect(() => buildRequest({ provider: 'compatible', model: 'm' }, { system: '', prompt: '' })).toThrow(/base URL/);
  });
  it('reads the reply text from each dialect and tolerates fenced JSON', () => {
    expect(extractText('anthropic', { content: [{ type: 'text', text: '{"a":1}' }] })).toBe('{"a":1}');
    expect(extractText('google', { candidates: [{ content: { parts: [{ text: '{"a":2}' }] } }] })).toBe('{"a":2}');
    expect(extractText('openai', { choices: [{ message: { content: '{"a":3}' } }] })).toBe('{"a":3}');
    expect(() => extractText('openai', { choices: [] })).toThrow(/empty/);
    expect(parseJsonReply('Sure!\n```json\n{"title":"Hi"}\n```')).toEqual({ title: 'Hi' });
    expect(() => parseJsonReply('no json here')).toThrow(/expected format/);
  });
  it('encrypts keys so they only open with the same secret', () => {
    const enc = encryptSecret('secret-one', 'sk-live-abc');
    expect(enc).not.toContain('sk-live'); expect(decryptSecret('secret-one', enc)).toBe('sk-live-abc'); expect(decryptSecret('secret-two', enc)).toBeNull();
  });
});

describe('digest schedule', () => {
  const tz = 'America/Chicago';
  it('finds the most recent scheduled time', () => {
    const wed = DateTime.fromISO('2026-12-16T15:00:00', { zone: tz }); // a Wednesday
    expect(lastScheduled(wed, 1, 7).toISO()).toBe(DateTime.fromISO('2026-12-14T07:00:00', { zone: tz }).toISO()); // Monday 7 AM
    expect(lastScheduled(DateTime.fromISO('2026-12-14T06:59:00', { zone: tz }), 1, 7).toISODate()).toBe('2026-12-07'); // not yet this Monday
    expect(lastScheduled(wed, 3, 9).toISO()).toBe(DateTime.fromISO('2026-12-16T09:00:00', { zone: tz }).toISO());
  });
  it('is due once per week, and not when long overdue or disabled', () => {
    const d = { enabled: true, day: 1, hour: 7 };
    const mon8 = DateTime.fromISO('2026-12-14T08:00:00', { zone: tz }).toMillis();
    expect(isDigestDue(d, mon8, tz)).toBe(true);
    expect(isDigestDue({ ...d, lastSentAt: new Date(mon8 - 3600_000 + 60_000) }, mon8, tz)).toBe(false); // already sent for it
    expect(isDigestDue(d, DateTime.fromISO('2026-12-16T08:00:00', { zone: tz }).toMillis(), tz)).toBe(false); // two days late
    expect(isDigestDue({ ...d, enabled: false }, mon8, tz)).toBe(false);
  });
});

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-ai-${Date.now()}`;
let reachable = false;
try { const c = new MongoClient(base, { serverSelectionTimeoutMS: 1500 }); await c.connect(); await c.close(); reachable = true; } catch { /* skip */ }

describe.skipIf(!reachable)('AI assist and digest API', () => {
  let app: FastifyInstance; let ctx: Ctx; let dir: string; let cookie = ''; let assetId = '';
  let model: http.Server; let modelUrl = ''; let reply: { status: number; body: any } = { status: 200, body: {} }; const seen: any[] = [];
  const json = { 'content-type': 'application/json' };
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined && !(payload instanceof Buffer) ? json : {}), ...headers } });
  const say = (content: unknown) => { reply = { status: 200, body: { choices: [{ message: { content: JSON.stringify(content) } }] } }; };

  beforeAll(async () => {
    model = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b || '{}') }); res.writeHead(reply.status, json); res.end(JSON.stringify(reply.body)); }); });
    await new Promise<void>((r) => model.listen(0, '127.0.0.1', r)); modelUrl = `http://127.0.0.1:${(model.address() as any).port}/v1`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-ai-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', ALLOW_PRIVATE_URLS: 'true' });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const events = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, events);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events, jobs, timelines, log: log as any };
    jobs.bind(ctx); app = await buildApp(ctx, log); await events.tail(); await jobs.startWorker();
    const r = await call('POST', '/api/v1/setup', { orgName: 'Grace Church', name: 'Owner One', email: 'o@test.dev', password: 'a-long-password-1', timezone: 'America/Chicago' });
    cookie = (r.headers['set-cookie'] as string).split(';')[0];
    const png = await sharp({ create: { width: 640, height: 360, channels: 3, background: '#0f3d30' } }).png().toBuffer();
    const meta = `filename ${Buffer.from('flyer.png').toString('base64')},filetype ${Buffer.from('image/png').toString('base64')}`;
    const create = await call('POST', '/api/v1/uploads', undefined, { 'tus-resumable': '1.0.0', 'upload-length': String(png.length), 'upload-metadata': meta });
    const patch = await call('PATCH', create.headers.location as string, png, { 'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' });
    assetId = patch.headers['upload-asset-id'] as string;
    for (let i = 0; i < 40; i++) { const a = (await call('GET', `/api/v1/assets/${assetId}`)).json(); if (a.status === 'ready') break; await new Promise((r) => setTimeout(r, 250)); }
  });
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ } await app?.close(); await new Promise((r) => model?.close(r));
    const c = new MongoClient(base); await c.connect(); await c.db(dbName).dropDatabase(); await c.close(); fs.rmSync(dir, { recursive: true, force: true });
  });

  it('is off until an admin sets a provider, and suggestions refuse until then', async () => {
    expect((await call('GET', '/api/v1/ai')).json()).toMatchObject({ configured: false, hasKey: false });
    expect((await call('GET', '/api/v1/org')).json().settings.ai).toEqual({ configured: false });
    expect((await call('POST', `/api/v1/assets/${assetId}/suggest`)).statusCode).toBe(409);
  });

  it('saves provider settings, keeps the key encrypted, and never returns it', async () => {
    expect((await call('PUT', '/api/v1/ai', { provider: 'compatible', model: 'llava' })).statusCode).toBe(400); // needs a base URL
    const r = await call('PUT', '/api/v1/ai', { provider: 'compatible', model: 'vision-1', baseUrl: modelUrl, apiKey: 'sk-test-SECRET1234' });
    expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ configured: true, hasKey: true, keyHint: '…1234', provider: 'compatible' });
    expect(r.body).not.toContain('SECRET'); expect((await call('GET', '/api/v1/org')).body).not.toContain('SECRET');
    const stored = JSON.stringify(await ctx.d.c.orgs.findOne({}));
    expect(stored).not.toContain('SECRET'); expect(stored).toContain('keyEnc');
    // Saving again without a key keeps the old one.
    expect((await call('PUT', '/api/v1/ai', { provider: 'compatible', model: 'vision-2', baseUrl: modelUrl })).json()).toMatchObject({ hasKey: true, model: 'vision-2' });
  });

  it('tests the connection with the saved key', async () => {
    say({ ok: true }); seen.length = 0;
    expect((await call('POST', '/api/v1/ai/test')).statusCode).toBe(200);
    expect(seen[0]).toMatchObject({ url: '/v1/chat/completions', auth: 'Bearer sk-test-SECRET1234' });
    reply = { status: 401, body: { error: { message: 'bad key' } } };
    const bad = await call('POST', '/api/v1/ai/test'); expect(bad.statusCode).toBe(422); expect(bad.json().error?.message ?? bad.json().message).toMatch(/rejected the API key/);
  });

  it('suggests a title, subtitle, tags and an end date from the graphic', async () => {
    await ctx.d.c.slides.insertOne({ _id: new (await import('mongodb')).ObjectId(), orgId: (await ctx.d.c.orgs.findOne({}))!._id, status: 'draft', assetId, title: 'x', fit: 'cover', window: {}, tags: ['youth'], createdBy: 'u', createdAt: new Date(), updatedAt: new Date() } as any);
    const future = DateTime.now().setZone('America/Chicago').plus({ days: 10 });
    say({ title: 'Winter Youth Retreat', subtitle: 'Jan 9 to 11, Camp Pine', tags: ['Youth', 'RETREAT!', 'x', 'a', 'b', 'c'], eventDate: future.toISODate() }); seen.length = 0;
    const r = await call('POST', `/api/v1/assets/${assetId}/suggest`); expect(r.statusCode).toBe(200);
    const s = r.json();
    expect(s).toMatchObject({ title: 'Winter Youth Retreat', subtitle: 'Jan 9 to 11, Camp Pine', eventDate: future.toISODate() });
    expect(s.tags).toEqual(['youth', 'retreat', 'a', 'b'].filter((t) => t.length >= 2)); // cleaned, lowercased, short ones dropped
    expect(DateTime.fromISO(s.endsAt, { zone: 'America/Chicago' }).toISODate()).toBe(future.toISODate()); expect(s.endsAt).toBe(future.endOf('day').toUTC().toISO());
    const sent = seen[0].body; expect(JSON.stringify(sent)).toContain('data:image/jpeg;base64,'); expect(sent.messages[1].content[0].text).toContain('youth'); // reuses the church's existing tags
  });

  it('ignores a date that has already passed', async () => {
    say({ title: 'Old', subtitle: '', tags: [], eventDate: '2020-01-01' });
    expect((await call('POST', `/api/v1/assets/${assetId}/suggest`)).json()).toMatchObject({ endsAt: null, eventDate: null });
  });

  it('turns provider errors into a readable message', async () => {
    reply = { status: 429, body: { error: { message: 'quota' } } };
    const r = await call('POST', `/api/v1/assets/${assetId}/suggest`); expect(r.statusCode).toBe(502); expect(JSON.stringify(r.json())).toMatch(/limiting requests/);
    say('not an object'); reply.body = { choices: [{ message: { content: 'sorry, I cannot' } }] };
    expect((await call('POST', `/api/v1/assets/${assetId}/suggest`)).statusCode).toBe(502);
  });

  it('removes the provider', async () => {
    expect((await call('DELETE', '/api/v1/ai')).json()).toMatchObject({ configured: false, hasKey: false });
    expect((await call('POST', `/api/v1/assets/${assetId}/suggest`)).statusCode).toBe(409);
  });

  it('saves the digest schedule, starts its clock when enabled, and sends a test to the admin only', async () => {
    const before = (await call('GET', '/api/v1/org')).json().settings.digest; expect(before).toMatchObject({ enabled: false, day: 1, hour: 7 });
    const r = await call('PATCH', '/api/v1/org', { settings: { digest: { enabled: true, day: 0, hour: 18 } } });
    expect(r.json().settings.digest).toMatchObject({ enabled: true, day: 0, hour: 18 });
    expect((await ctx.d.c.orgs.findOne({}))!.settings.digest!.lastSentAt).toBeTruthy();
    ctx.mail.outbox.length = 0;
    const t = await call('POST', '/api/v1/digest/test'); expect(t.json()).toMatchObject({ ok: true, to: 'o@test.dev' });
    expect(ctx.mail.outbox).toHaveLength(1);
    expect(ctx.mail.outbox[0]).toMatchObject({ to: 'o@test.dev' }); expect(ctx.mail.outbox[0].subject).toMatch(/^\[Test\] Weekly digest/);
    expect(ctx.mail.outbox[0].html).toContain('Grace Church'); expect(ctx.mail.outbox[0].html).toContain('Open the dashboard');
  });

  it('sends the digest once when it comes due, to owners and admins', async () => {
    const org = (await ctx.d.c.orgs.findOne({}))!;
    await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.digest': { enabled: true, day: 1, hour: 7, lastSentAt: null } } });
    const due = lastScheduled(DateTime.now().setZone(org.timezone), 1, 7).toMillis() + 60_000; ctx.mail.outbox.length = 0;
    expect(await runDigests(ctx, due)).toBe(1); expect(ctx.mail.outbox).toHaveLength(1);
    expect(await runDigests(ctx, due + 120_000)).toBe(0); // already sent for this week
  });
});
