// Planning Center: connection (token and OAuth), reading events, the From calendar helpers, and auto-updating calendar slides.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import sharp from 'sharp';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { DateTime } from 'luxon';
import { MongoClient, ObjectId } from 'mongodb';
import type { FastifyInstance } from 'fastify';
import { BoardConfigSchema, type CalEvent } from '@churchscreens/shared';
import { loadConfig } from '../src/config.js';
import { connectDb } from '../src/db.js';
import { createStorage } from '../src/storage.js';
import { createMailer } from '../src/mail.js';
import { Events } from '../src/events.js';
import { Jobs } from '../src/jobs.js';
import { Timelines } from '../src/services/timeline.js';
import { buildApp } from '../src/app.js';
import { signState, verifyState } from '../src/services/pco.js';
import { encryptSecret, decryptSecret } from '../src/services/secrets.js';
import { boardHash, renderBoard, selectEvents, W, H } from '../src/services/boardRender.js';
import { refreshDueBoards } from '../src/services/board.js';
import type { Ctx } from '../src/context.js';

const tz = 'America/Chicago';
const cfgOf = (o: object = {}) => BoardConfigSchema.parse(o);
const ev = (i: number, name: string, startsAt: string, extra: Partial<CalEvent> = {}): CalEvent => ({ id: `i${i}`, eventId: `e${i}`, name, summary: '', startsAt, endsAt: null, allDay: false, location: '', imageUrl: null, url: null, recurrence: null, ...extra });

describe('OAuth state', () => {
  const c = { cfg: { SESSION_SECRET: 's'.repeat(40) } } as any;
  it('round-trips, expires, and rejects tampering', () => {
    const st = signState(c, { orgId: 'o1', userId: 'u1' }, 1000);
    expect(verifyState(c, st, 2000)).toEqual({ orgId: 'o1', userId: 'u1' });
    expect(verifyState(c, st, 1000 + 11 * 60_000)).toBeNull();
    const [body, sig] = st.split('.'); const forged = Buffer.from(JSON.stringify({ orgId: 'o2', userId: 'u1', exp: 9e15 })).toString('base64url');
    expect(verifyState(c, `${forged}.${sig}`, 2000)).toBeNull(); expect(verifyState(c, `${body}.x`, 2000)).toBeNull(); expect(verifyState(c, 'junk', 2000)).toBeNull();
    expect(verifyState({ cfg: { SESSION_SECRET: 'z'.repeat(40) } } as any, st, 2000)).toBeNull();
  });
});

describe('choosing events for the slide', () => {
  const now = DateTime.fromISO('2026-12-16T09:00', { zone: tz }).toMillis(); // a Wednesday
  const at = (d: string) => DateTime.fromISO(d, { zone: tz }).toUTC().toISO()!;
  const events = [ev(1, 'Past today', at('2026-12-16T07:00'), { endsAt: at('2026-12-16T08:00') }), ev(2, 'Youth', at('2026-12-16T18:00')), ev(3, 'Worship', at('2026-12-20T10:30'), { eventId: 'w' }), ev(4, 'Worship', at('2026-12-27T10:30'), { eventId: 'w' }), ev(5, 'Next week', at('2026-12-23T10:00')), ev(6, 'Far', at('2027-02-01T10:00'))];
  it('rolling window: drops finished and far events and collapses repeats', () => {
    const s = selectEvents(events, cfgOf({ range: { mode: 'rolling', days: 7 } }), now, tz);
    expect(s.shown.map((x) => x.ev.name)).toEqual(['Youth', 'Worship']); expect(s.shown[1].extra).toBe(0); // the second Worship is 11 days out
    const s2 = selectEvents(events, cfgOf({ range: { mode: 'rolling', days: 14 } }), now, tz);
    expect(s2.shown.map((x) => x.ev.name)).toEqual(['Youth', 'Worship', 'Next week']); expect(s2.shown[1].extra).toBe(1); // both Sundays fall in 14 days
    const s3 = selectEvents(events, cfgOf({ range: { mode: 'rolling', days: 14 }, collapseRepeats: false }), now, tz);
    expect(s3.shown.length).toBe(4);
  });
  it('week mode ends on the chosen week start', () => {
    const sun = selectEvents(events, cfgOf({ range: { mode: 'week', days: 7, weekStart: 0 } }), now, tz); // Sun Dec 13 to Sat Dec 19
    expect(sun.shown.map((x) => x.ev.name)).toEqual(['Youth']);
    const mon = selectEvents(events, cfgOf({ range: { mode: 'week', days: 7, weekStart: 1 } }), now, tz); // Mon Dec 14 to Sun Dec 20
    expect(mon.shown.map((x) => x.ev.name)).toEqual(['Youth', 'Worship']);
  });
  it('caps the count and reports the overflow', () => {
    const many = Array.from({ length: 9 }, (_, i) => ev(i + 10, `E${i}`, at(`2026-12-1${7 + (i % 3)}T1${i % 9}:00`)));
    const s = selectEvents(many, cfgOf({ maxEvents: 4 }), now, tz); expect(s.shown.length).toBe(4); expect(s.overflow).toBe(5); expect(s.total).toBe(9);
  });
  it('hashes what is shown, so only real changes redraw', () => {
    const cfg = cfgOf(); const a = selectEvents(events, cfg, now, tz); const h = boardHash(cfg, a, now, tz, null);
    expect(boardHash(cfg, selectEvents(events, cfg, now, tz), now + 60_000, tz, null)).toBe(h);
    expect(boardHash(cfg, selectEvents(events.map((e) => (e.id === 'i2' ? { ...e, location: 'Room 5' } : e)), cfg, now, tz), now, tz, null)).not.toBe(h);
    expect(boardHash(cfgOf({ title: 'Other' }), a, now, tz, null)).not.toBe(h);
    expect(boardHash(cfg, a, now + 86400_000, tz, null)).not.toBe(h); // a new day relabels "Today"
  });
  it.each(['list', 'by-day', 'cards'] as const)('draws the %s layout at 1920 x 1080', async (layout) => {
    const cfg = cfgOf({ layout, show: { summary: true, endTime: true }, style: { align: 'center', bg2: '#1f6f5a' } });
    const png = await renderBoard(cfg, selectEvents(events, cfg, now, tz), { tz, nowMs: now });
    const m = await sharp(png).metadata(); expect([m.width, m.height]).toEqual([W, H]);
  });
  it('draws the empty message', async () => {
    const cfg = cfgOf(); const png = await renderBoard(cfg, selectEvents([], cfg, now, tz), { tz, nowMs: now }); expect((await sharp(png).metadata()).width).toBe(W);
  });
  it('validates the settings', () => {
    expect(BoardConfigSchema.safeParse({ style: { bg: 'red' } }).success).toBe(false);
    expect(BoardConfigSchema.safeParse({ maxEvents: 99 }).success).toBe(false);
    expect(cfgOf().layout).toBe('list');
  });
});

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-pco-${Date.now()}`;
let reachable = false;
try { const c = new MongoClient(base, { serverSelectionTimeoutMS: 1500 }); await c.connect(); await c.close(); reachable = true; } catch { /* skip */ }

describe.skipIf(!reachable)('Planning Center API', () => {
  let app: FastifyInstance; let ctx: Ctx; let dir: string; let cookie = '';
  let pco: http.Server; let pcoUrl = ''; const seen: { url: string; auth?: string }[] = [];
  const png = fs.readFileSync(new URL('./fixture.png', import.meta.url).pathname.replace('fixture.png', 'nonexistent'), { flag: 'a+' }); void png;
  const json = { 'content-type': 'application/json' };
  const day = (n: number, h = 18) => DateTime.now().setZone(tz).plus({ days: n }).set({ hour: h, minute: 0, second: 0, millisecond: 0 }).toUTC().toISO()!;
  let inst: any[] = []; let canceled = false;
  const mkInst = (id: string, eid: string, start: string, extra: any = {}) => ({ type: 'EventInstance', id, attributes: { starts_at: new Date(Date.parse(start) - 1800_000).toISOString(), ends_at: new Date(Date.parse(start) + 7200_000).toISOString(), published_starts_at: start, published_ends_at: new Date(Date.parse(start) + 5400_000).toISOString(), all_day_event: false, location: 'Fellowship Hall', church_center_url: 'https://x.churchcenter.com/' + id, compact_recurrence_description: null, ...extra }, relationships: { event: { data: { type: 'Event', id: eid } } } });
  let events: Record<string, any> = {};
  const setEvents = () => {
    events = {
      e1: { type: 'Event', id: 'e1', attributes: { name: 'Youth Group', summary: 'Games &amp; a <b>message</b>', visible_in_church_center: true, approval_status: 'A', image_url: `${pcoUrl}/img/flyer.png` } },
      e2: { type: 'Event', id: 'e2', attributes: { name: 'Staff Meeting', summary: '', visible_in_church_center: false, approval_status: 'A' } },
      e3: { type: 'Event', id: 'e3', attributes: { name: 'Choir Rehearsal', summary: '', visible_in_church_center: true, approval_status: 'A' } },
      e4: { type: 'Event', id: 'e4', attributes: { name: 'Pending Thing', summary: '', visible_in_church_center: true, approval_status: 'P' } },
      e5: { type: 'Event', id: 'e5', attributes: { name: 'Sunday Worship', summary: '', visible_in_church_center: true, approval_status: 'A' } },
    };
    inst = [mkInst('1', 'e1', day(2)), mkInst('2', 'e2', day(3)), mkInst('3', 'e3', day(3, 19)), mkInst('4', 'e4', day(4)), mkInst('5', 'e5', day(4, 10), { compact_recurrence_description: 'Weekly on Sunday' }), mkInst('6', 'e5', day(11, 10))];
  };
  let tokenCalls: any[] = [];

  beforeAll(async () => {
    const flyer = await sharp({ create: { width: 800, height: 450, channels: 3, background: '#7a2e2e' } }).png().toBuffer();
    pco = http.createServer((req, res) => {
      const u = new URL(req.url!, 'http://x'); seen.push({ url: u.pathname + u.search, auth: req.headers.authorization });
      const send = (code: number, body: unknown, h: Record<string, string> = json) => { res.writeHead(code, h); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
      if (u.pathname === '/img/flyer.png') return send(200, flyer, { 'content-type': 'image/png' });
      if (u.pathname === '/oauth/token') { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { const p = JSON.parse(b); tokenCalls.push(p); send(200, { access_token: `acc-${tokenCalls.length}`, refresh_token: `ref-${tokenCalls.length}`, expires_in: 7200, created_at: Math.floor(Date.now() / 1000) }); }); return; }
      if (u.pathname === '/v1/chat/completions') return send(200, { choices: [{ message: { content: JSON.stringify({ title: 'Youth Group', subtitle: 'Games and a message', tags: ['Youth', 'weekly'] }) } }] });
      const a = req.headers.authorization ?? '';
      const ok = a === `Basic ${Buffer.from('app-id-12345:secret-67890').toString('base64')}` || /^Bearer acc-/.test(a) || a === 'Bearer stale';
      if (!ok || a === 'Bearer stale') return send(401, { errors: [{ detail: 'bad' }] });
      if (u.pathname === '/calendar/v2') return send(200, { data: { type: 'Organization', attributes: { name: 'Grace Church' } } });
      if (u.pathname === '/calendar/v2/event_instances') {
        const offset = Number(u.searchParams.get('offset') ?? 0); const page = inst.filter((i) => !(canceled && i.id === '1')).slice(offset, offset + 3);
        const more = offset + 3 < inst.length;
        return send(200, { data: page, included: Object.values(events), links: more ? { next: `${pcoUrl}/calendar/v2/event_instances?offset=${offset + 3}&include=event&order=starts_at` } : {} });
      }
      if (u.pathname === '/calendar/v2/tags') return send(200, { data: [{ type: 'Tag', id: 't1', attributes: { name: 'Youth', color: '#ff0000' } }, { type: 'Tag', id: 't2', attributes: { name: 'Staff Only', color: null } }], links: {} });
      if (u.pathname === '/calendar/v2/tags/t1/events') return send(200, { data: [{ type: 'Event', id: 'e1' }], links: {} });
      if (u.pathname === '/calendar/v2/tags/t2/events') return send(200, { data: [{ type: 'Event', id: 'e3' }], links: {} });
      send(404, { error: 'nope' });
    });
    await new Promise<void>((r) => pco.listen(0, '127.0.0.1', r)); pcoUrl = `http://127.0.0.1:${(pco.address() as any).port}`; setEvents();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-pco-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', ALLOW_PRIVATE_URLS: 'true', PCO_API_URL: pcoUrl });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const evs = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, evs);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events: evs, jobs, timelines, log: log as any };
    jobs.bind(ctx); app = await buildApp(ctx, log); await evs.tail(); await jobs.startWorker();
    const r = await call('POST', '/api/v1/setup', { orgName: 'Grace Church', name: 'Owner One', email: 'o@test.dev', password: 'a-long-password-1', timezone: tz });
    cookie = (r.headers['set-cookie'] as string).split(';')[0];
  });
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ } await app?.close(); await new Promise((r) => pco?.close(r));
    const c = new MongoClient(base); await c.connect(); await c.db(dbName).dropDatabase(); await c.close(); fs.rmSync(dir, { recursive: true, force: true });
  });
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined ? json : {}), ...headers } });
  const org = async () => (await ctx.d.c.orgs.findOne({}))!;

  it('is off until connected', async () => {
    expect((await call('GET', '/api/v1/org')).json().settings.pco).toMatchObject({ connected: false, oauthAvailable: false });
    expect((await call('GET', '/api/v1/calendar/events')).statusCode).toBe(409);
    expect((await call('POST', '/api/v1/pco/oauth/start')).statusCode).toBe(400); // no OAuth app on this server
  });

  it('rejects bad credentials with a readable message, and saves good ones encrypted', async () => {
    const bad = await call('PUT', '/api/v1/pco/token', { appId: 'wrong-app-id', secret: 'wrong-secret-1' });
    expect(bad.statusCode).toBe(422); expect(JSON.stringify(bad.json())).toMatch(/rejected the credentials/);
    expect((await org()).settings.pco).toBeFalsy();
    const ok = await call('PUT', '/api/v1/pco/token', { appId: 'app-id-12345', secret: 'secret-67890' });
    expect(ok.statusCode).toBe(200); expect(ok.json()).toMatchObject({ connected: true, kind: 'token', account: 'Grace Church', hint: '…7890' });
    expect(ok.body).not.toContain('secret-67890');
    const stored = JSON.stringify(await ctx.d.c.orgs.findOne({})); expect(stored).not.toContain('secret-67890'); expect(stored).toContain('credEnc');
    const o = await call('GET', '/api/v1/org'); expect(o.body).not.toContain('secret-67890'); expect(o.json().settings.pco.hint).toBeNull();
    expect((await call('POST', '/api/v1/pco/test')).json()).toMatchObject({ ok: true, account: 'Grace Church' });
  });

  it('lists upcoming events: pages through, hides unpublished and unapproved ones, cleans text', async () => {
    const r = await call('GET', '/api/v1/calendar/events?days=60'); expect(r.statusCode).toBe(200);
    const names = r.json().events.map((e: CalEvent) => e.name);
    expect(names).toEqual(['Youth Group', 'Choir Rehearsal', 'Sunday Worship', 'Sunday Worship']); // staff meeting (not published) and pending thing are hidden
    const y = r.json().events[0]; expect(y.summary).toBe('Games & a message'); expect(y.location).toBe('Fellowship Hall'); expect(y.imageUrl).toContain('/img/flyer.png');
    expect(y.startsAt).toBe(day(2)); expect(y.endsAt).toBe(new Date(Date.parse(day(2)) + 5400_000).toISOString()); // the Church Center times, not the setup-inclusive ones
    expect(r.json().events[2].recurrence).toBe('Weekly on Sunday');
    expect(seen.some((s) => s.url.includes('offset=3'))).toBe(true); // used the second page
    expect(seen.find((s) => s.url.includes('/event_instances'))!.url).toMatch(/filter=future(,|%2C)not_canceled/);
    const q = await call('GET', '/api/v1/calendar/events?q=choir'); expect(q.json().events.map((e: CalEvent) => e.name)).toEqual(['Choir Rehearsal']);
    expect((await call('GET', '/api/v1/calendar/events?days=3')).json().events.map((e: CalEvent) => e.name)).toEqual(['Youth Group']);
  });

  it('respects tag and visibility options', async () => {
    expect((await call('GET', '/api/v1/calendar/tags')).json().map((t: any) => t.name)).toEqual(['Staff Only', 'Youth']);
    await call('PUT', '/api/v1/pco/options', { leadDays: 7, endMode: 'end', visibility: 'church-center', includeTagIds: ['t1'], excludeTagIds: [], excludeWords: [] });
    expect((await call('GET', '/api/v1/calendar/events?refresh=true')).json().events.map((e: CalEvent) => e.name)).toEqual(['Youth Group']);
    await call('PUT', '/api/v1/pco/options', { leadDays: 7, endMode: 'end', visibility: 'all', includeTagIds: [], excludeTagIds: ['t2'], excludeWords: ['worship'] });
    expect((await call('GET', '/api/v1/calendar/events?refresh=true')).json().events.map((e: CalEvent) => e.name)).toEqual(['Youth Group', 'Staff Meeting']);
    const saved = (await call('GET', '/api/v1/org')).json().settings.pco.options; expect(saved).toMatchObject({ leadDays: 7, endMode: 'end', visibility: 'all' });
    await call('PUT', '/api/v1/pco/options', { leadDays: 14, endMode: 'end-of-day', visibility: 'church-center', includeTagIds: [], excludeTagIds: [], excludeWords: [] });
  });

  let assetId = '';
  it('imports an event picture into the media library', async () => {
    fs.rmSync(ctx.cfg.tmpPathAbs, { recursive: true, force: true });
    const evs = (await call('GET', '/api/v1/calendar/events?refresh=true')).json().events as CalEvent[];
    const r = await call('POST', `/api/v1/calendar/events/${evs[0].id}/image`, {}); expect(r.statusCode).toBe(201);
    assetId = r.json().id; expect(r.json()).toMatchObject({ type: 'image', name: 'Youth Group' });
    expect((await call('POST', `/api/v1/calendar/events/${evs[1].id}/image`, {})).statusCode).toBe(409); // no image
    expect((await call('POST', '/api/v1/calendar/events/nope/image', {})).statusCode).toBe(404);
  });

  it('pairs with AI assist: the calendar wins on the date, and text-only polish works', async () => {
    const m = `${pcoUrl}/v1`;
    expect((await call('PUT', '/api/v1/ai', { provider: 'compatible', model: 'm', baseUrl: m, apiKey: 'sk-test-123456' })).statusCode).toBe(200);
    const e = { name: 'Youth Group', startsAt: day(2), endsAt: day(2, 20), location: 'Fellowship Hall', summary: 'Games' };
    for (let i = 0; i < 40; i++) { if ((await call('GET', `/api/v1/assets/${assetId}`)).json().status === 'ready') break; await new Promise((r) => setTimeout(r, 250)); }
    const s = await call('POST', `/api/v1/assets/${assetId}/suggest`, { event: e }); expect(s.statusCode).toBe(200);
    expect(DateTime.fromISO(s.json().endsAt, { zone: tz }).toISODate()).toBe(DateTime.fromISO(e.endsAt, { zone: tz }).toISODate()); // from the calendar, not the model
    const d = await call('POST', '/api/v1/calendar/describe', { event: e }); expect(d.json()).toEqual({ title: 'Youth Group', subtitle: 'Games and a message', tags: ['youth', 'weekly'] });
    await call('DELETE', '/api/v1/ai');
    expect((await call('POST', '/api/v1/calendar/describe', { event: e })).statusCode).toBe(409);
  });

  let slideId = ''; const cfg = { title: 'This week at church', range: { mode: 'rolling', days: 14, weekStart: 0 } };
  const assetOf = async () => (await call('GET', `/api/v1/slides/${slideId}`)).json().assetId as string;
  it('previews a calendar slide without saving anything', async () => {
    const p = await call('POST', '/api/v1/calendar-boards/preview', { config: cfg }); expect(p.statusCode).toBe(200);
    expect(p.json().image).toMatch(/^data:image\/jpeg;base64,/); expect(p.json()).toMatchObject({ shown: 3, total: 3 });
    expect(await ctx.d.c.boards.countDocuments()).toBe(0);
    expect((await call('POST', '/api/v1/calendar-boards/preview', { config: { style: { bg: 'nope' } } })).statusCode).toBe(400);
  });
  it('creates a calendar slide: a draft slide whose picture is ready', async () => {
    fs.rmSync(ctx.cfg.tmpPathAbs, { recursive: true, force: true }); // an S3-backed server has no scratch folder until something makes it
    const r = await call('POST', '/api/v1/calendar-boards', { config: cfg, tags: ['lobby'] }); expect(r.statusCode).toBe(201);
    slideId = r.json().slideId; const s = (await call('GET', `/api/v1/slides/${slideId}`)).json();
    expect(s).toMatchObject({ status: 'draft', title: 'This week at church', durationSec: 15 }); expect(s.asset).toMatchObject({ type: 'image', status: 'ready' });
    expect((await call('GET', `/api/v1/calendar-boards/${slideId}`)).json()).toMatchObject({ eventCount: 3, updating: false, error: null });
    expect((await call('GET', '/api/v1/calendar-boards/' + new ObjectId())).statusCode).toBe(404);
    expect((await ctx.d.c.assets.findOne({ _id: new ObjectId(s.assetId) }))!.tags).toContain('calendar-board');
  });
  it('does nothing when nothing changed, and swaps the picture when the calendar does', async () => {
    const first = await assetOf(); const n0 = await ctx.d.c.assets.countDocuments();
    clearTimeout(0); const b = (await ctx.d.c.boards.findOne({ slideId }))!;
    expect(await refreshDueBoards(ctx, Date.now() + 2 * 3600_000)).toBe(1);
    expect(await assetOf()).toBe(first); expect(await ctx.d.c.assets.countDocuments()).toBe(n0); void b;
    canceled = true; (await import('../src/services/pco.js')).clearPcoCache((await org())._id);
    const r = await call('POST', `/api/v1/calendar-boards/${slideId}/refresh`, {}); expect(r.json()).toMatchObject({ eventCount: 2, updating: false });
    const second = await assetOf(); expect(second).not.toBe(first);
    expect(await ctx.d.c.assets.findOne({ _id: new ObjectId(first) })).toBeNull(); // the old picture is cleaned up
    expect(await ctx.d.c.assets.countDocuments()).toBe(n0);
  });
  it('saving new settings redraws right away', async () => {
    const before = await assetOf();
    const r = await call('PUT', `/api/v1/calendar-boards/${slideId}`, { config: { ...cfg, layout: 'cards', title: 'Coming up' } }); expect(r.statusCode).toBe(200);
    expect(r.json().config).toMatchObject({ layout: 'cards', title: 'Coming up' }); expect(await assetOf()).not.toBe(before);
  });
  it('pauses a published slide while the calendar is empty, and resumes it', async () => {
    await call('PATCH', `/api/v1/slides/${slideId}`, {}); await ctx.d.c.slides.updateOne({ _id: new ObjectId(slideId) }, { $set: { status: 'published' } });
    await call('PUT', `/api/v1/calendar-boards/${slideId}`, { config: { ...cfg, range: { mode: 'rolling', days: 1, weekStart: 0 }, empty: { mode: 'pause', message: 'Nothing today' } } });
    expect((await ctx.d.c.slides.findOne({ _id: new ObjectId(slideId) }))!.pausedAt).toBeTruthy();
    await call('PUT', `/api/v1/calendar-boards/${slideId}`, { config: cfg });
    expect((await ctx.d.c.slides.findOne({ _id: new ObjectId(slideId) }))!.pausedAt).toBeFalsy();
  });
  it('records a friendly error when Planning Center fails, then recovers', async () => {
    const o = await org(); const saved = o.settings.pco!.credEnc;
    await ctx.d.c.orgs.updateOne({ _id: o._id }, { $set: { 'settings.pco.credEnc': encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify({ kind: 'token', appId: 'x-bad-app-id', secret: 'x-bad-secret' })) } }); (await import('../src/services/pco.js')).clearPcoCache(o._id);
    await ctx.d.c.boards.updateOne({ slideId }, { $set: { lastCheckedAt: null } });
    await refreshDueBoards(ctx); expect((await call('GET', `/api/v1/calendar-boards/${slideId}`)).json().error).toMatch(/rejected the credentials/);
    await ctx.d.c.orgs.updateOne({ _id: o._id }, { $set: { 'settings.pco.credEnc': saved } }); (await import('../src/services/pco.js')).clearPcoCache(o._id);
    await call('POST', `/api/v1/calendar-boards/${slideId}/refresh`, {}); expect((await call('GET', `/api/v1/calendar-boards/${slideId}`)).json().error).toBeNull();
  });
  it('stops updating on request but keeps the slide', async () => {
    expect((await call('DELETE', `/api/v1/calendar-boards/${slideId}`)).statusCode).toBe(200);
    expect((await call('GET', `/api/v1/calendar-boards/${slideId}`)).statusCode).toBe(404); expect((await call('GET', `/api/v1/slides/${slideId}`)).statusCode).toBe(200);
    expect((await ctx.d.c.assets.findOne({ _id: new ObjectId(await assetOf()) }))!.tags).not.toContain('calendar-board');
  });

  it('can turn calendar slides off without disconnecting', async () => {
    const opts = (await call('GET', '/api/v1/org')).json().settings.pco.options; expect(opts.boardEnabled).toBe(true);
    await call('PUT', '/api/v1/pco/options', { ...opts, boardEnabled: false });
    expect((await call('POST', '/api/v1/calendar-boards', { config: cfg })).statusCode).toBe(409);
    expect((await call('POST', '/api/v1/calendar-boards/preview', { config: cfg })).statusCode).toBe(409);
    expect((await call('GET', '/api/v1/calendar/events')).statusCode).toBe(200); // the picker still works
    const r = await call('POST', '/api/v1/calendar-boards', { config: cfg }); expect(JSON.stringify(r.json())).toMatch(/turned off/);
    await call('PUT', '/api/v1/pco/options', { ...opts, boardEnabled: true });
    expect((await call('POST', '/api/v1/calendar-boards/preview', { config: cfg })).statusCode).toBe(200);
  });
  it('disconnects', async () => {
    expect((await call('DELETE', '/api/v1/pco')).json()).toMatchObject({ connected: false });
    expect((await call('GET', '/api/v1/calendar/events')).statusCode).toBe(409);
  });
});

describe.skipIf(!reachable)('Planning Center OAuth', () => {
  let app: FastifyInstance; let ctx: Ctx; let dir: string; let cookie = ''; let orgId = '';
  let pco: http.Server; let pcoUrl = ''; const auths: string[] = []; const tokenCalls: any[] = [];
  const json = { 'content-type': 'application/json' };
  const db = `${dbName}-oauth`;
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) => app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined ? json : {}), ...headers } });

  beforeAll(async () => {
    pco = http.createServer((req, res) => {
      const u = new URL(req.url!, 'http://x'); const send = (c: number, b: unknown) => { res.writeHead(c, json); res.end(JSON.stringify(b)); };
      if (u.pathname === '/oauth/token') { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { const p = JSON.parse(b); tokenCalls.push(p); if (p.grant_type === 'refresh_token' && p.refresh_token === 'dead') return send(400, { error: 'invalid_grant' }); send(200, { access_token: `acc-${tokenCalls.length}`, refresh_token: `ref-${tokenCalls.length}`, expires_in: 7200, created_at: Math.floor(Date.now() / 1000) }); }); return; }
      auths.push(req.headers.authorization ?? '');
      if (u.pathname === '/calendar/v2') return send(200, { data: { attributes: { name: 'Grace Church' } } });
      if (u.pathname === '/calendar/v2/tags') return send(200, { data: [], links: {} });
      send(404, {});
    });
    await new Promise<void>((r) => pco.listen(0, '127.0.0.1', r)); pcoUrl = `http://127.0.0.1:${(pco.address() as any).port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-pco2-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${db}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', PCO_API_URL: pcoUrl, PCO_CLIENT_ID: 'client-123', PCO_CLIENT_SECRET: 'client-secret', PUBLIC_URL: 'https://screens.example.org' });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const evs = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, evs);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events: evs, jobs, timelines, log: log as any };
    jobs.bind(ctx); app = await buildApp(ctx, log); await evs.tail(); await jobs.startWorker();
    const r = await call('POST', '/api/v1/setup', { orgName: 'Grace Church', name: 'Owner One', email: 'o@test.dev', password: 'a-long-password-1', timezone: tz });
    cookie = (r.headers['set-cookie'] as string).split(';')[0]; orgId = String((await d.c.orgs.findOne({}))!._id);
  });
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ } await app?.close(); await new Promise((r) => pco?.close(r));
    const c = new MongoClient(base); await c.connect(); await c.db(db).dropDatabase(); await c.close(); fs.rmSync(dir, { recursive: true, force: true });
  });
  const stateOf = (url: string) => new URL(url).searchParams.get('state')!;

  it('offers a Connect button when the server has an app', async () => {
    expect((await call('GET', '/api/v1/org')).json().settings.pco.oauthAvailable).toBe(true);
    const s = (await call('POST', '/api/v1/pco/oauth/start', {})).json().url as string; const u = new URL(s);
    expect(u.origin + u.pathname).toBe('https://api.planningcenteronline.com/oauth/authorize');
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ client_id: 'client-123', response_type: 'code', scope: 'calendar', redirect_uri: 'https://screens.example.org/api/v1/pco/oauth/callback' });
  });
  it('completes the connection only for the signed-in admin who started it', async () => {
    const st = stateOf((await call('POST', '/api/v1/pco/oauth/start', {})).json().url);
    expect((await call('GET', `/api/v1/pco/oauth/callback?code=abc&state=bad`)).statusCode).toBe(400);
    expect((await call('GET', `/api/v1/pco/oauth/callback?code=abc&state=${st}`, undefined, { cookie: '' })).statusCode).toBe(401); // not signed in
    const other = signState(ctx, { orgId, userId: String(new ObjectId()) }); expect((await call('GET', `/api/v1/pco/oauth/callback?code=abc&state=${other}`)).statusCode).toBe(401); // somebody else's link
    const r = await call('GET', `/api/v1/pco/oauth/callback?code=abc&state=${st}`);
    expect(r.statusCode).toBe(302); expect(r.headers.location).toBe('/settings/planning-center?pco=connected');
    expect(tokenCalls[0]).toMatchObject({ grant_type: 'authorization_code', code: 'abc', client_id: 'client-123', redirect_uri: 'https://screens.example.org/api/v1/pco/oauth/callback' });
    expect((await call('GET', '/api/v1/pco')).json()).toMatchObject({ connected: true, kind: 'oauth', account: 'Grace Church' });
    const stored = JSON.stringify(await ctx.d.c.orgs.findOne({})); expect(stored).not.toContain('acc-1'); expect(stored).not.toContain('client-secret');
    expect(auths.at(-1)).toBe('Bearer acc-1');
  });
  it('refreshes an expired access token and keeps the new one', async () => {
    const o = (await ctx.d.c.orgs.findOne({}))!;
    await ctx.d.c.orgs.updateOne({ _id: o._id }, { $set: { 'settings.pco.credEnc': encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify({ kind: 'oauth', access: 'old', refresh: 'ref-1', expiresAt: Date.now() - 1000 })) } }); (await import('../src/routes/../http.js')).resetSingleOrgCache();
    expect((await call('GET', '/api/v1/calendar/tags?refresh=true')).statusCode).toBe(200);
    expect(tokenCalls.at(-1)).toMatchObject({ grant_type: 'refresh_token', refresh_token: 'ref-1' }); expect(auths.at(-1)).toBe(`Bearer acc-${tokenCalls.length}`);
    const cred = JSON.parse(decryptSecret(ctx.cfg.SESSION_SECRET, (await ctx.d.c.orgs.findOne({}))!.settings.pco!.credEnc)!); expect(cred).toMatchObject({ kind: 'oauth', access: `acc-${tokenCalls.length}`, refresh: `ref-${tokenCalls.length}` });
  });
  it('asks the admin to reconnect when the refresh token is dead', async () => {
    const o = (await ctx.d.c.orgs.findOne({}))!;
    await ctx.d.c.orgs.updateOne({ _id: o._id }, { $set: { 'settings.pco.credEnc': encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify({ kind: 'oauth', access: 'old', refresh: 'dead', expiresAt: Date.now() - 1000 })) } }); (await import('../src/http.js')).resetSingleOrgCache();
    const r = await call('GET', '/api/v1/calendar/tags?refresh=true'); expect(r.statusCode).toBe(422); expect(JSON.stringify(r.json())).toMatch(/connect again/);
  });
});
