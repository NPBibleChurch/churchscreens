// Sign in with Google Workspace: domain checks, default role, and who may join.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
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

const base = process.env.TEST_MONGO_URL ?? 'mongodb://127.0.0.1:27117';
const dbName = `cs-test-google-${Date.now()}`;
const json = { 'content-type': 'application/json' };
const jwt = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;

describe('google sign-in', () => {
  let app: FastifyInstance; let ctx: Ctx; let dir: string; let cookie = ''; let mock: http.Server; let mockUrl = '';
  let claims: any = null; let tokenOk = true; let lastForm = '';
  const call = (method: any, url: string, payload?: unknown, headers: Record<string, string> = {}) => app.inject({ method, url, payload: payload as any, headers: { ...(cookie ? { cookie } : {}), ...(payload !== undefined ? json : {}), ...headers } });

  beforeAll(async () => {
    mock = http.createServer((req, res) => { const ch: Buffer[] = []; req.on('data', (c) => ch.push(c)); req.on('end', () => { lastForm = Buffer.concat(ch).toString(); res.setHeader('content-type', 'application/json'); if (!tokenOk) { res.statusCode = 400; res.end('{"error":"invalid_grant"}'); } else res.end(JSON.stringify({ id_token: jwt(claims) })); }); });
    await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r)); mockUrl = `http://127.0.0.1:${(mock.address() as any).port}`;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-google-'));
    const cfg = loadConfig({ MONGO_URL: `${base}/${dbName}`, SESSION_SECRET: 'x'.repeat(40), STORAGE_PATH: `${dir}/blobs`, TMP_PATH: `${dir}/tmp`, LOG_LEVEL: 'silent', NODE_ENV: 'test', GOOGLE_TOKEN_URL: `${mockUrl}/token`, GOOGLE_AUTH_URL: 'https://accounts.example/auth' });
    const log = pino({ level: 'silent' });
    const d = await connectDb(cfg); const evs = new Events(d); const jobs = new Jobs(d, cfg); const timelines = new Timelines(d, evs);
    ctx = { cfg, d, storage: createStorage(cfg), mail: createMailer(cfg, log as any), events: evs, jobs, timelines, log: log as any };
    jobs.bind(ctx); app = await buildApp(ctx, log); await evs.tail(); await jobs.startWorker();
    const r = await call('POST', '/api/v1/setup', { orgName: 'Grace Church', name: 'Owner One', email: 'o@grace.org', password: 'a-long-password-1', timezone: 'America/Chicago' });
    cookie = (r.headers['set-cookie'] as string).split(';')[0];
  }, 60000);
  afterAll(async () => {
    await ctx?.events.stop(); try { await ctx?.jobs.stop(); } catch { /* */ } await app?.close(); await new Promise((r) => mock?.close(r));
    const c = new MongoClient(base); await c.connect(); await c.db(dbName).dropDatabase(); await c.close(); fs.rmSync(dir, { recursive: true, force: true });
  });

  const good = (over: object = {}) => ({ iss: 'https://accounts.google.com', aud: 'cid.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600, email: 'pat@grace.org', email_verified: true, hd: 'grace.org', name: 'Pat Smith', ...over });
  /** Runs the whole round trip. `claims` are filled in with the nonce Google would echo back. */
  const login = async (over: object = {}, opts: { state?: string; cookie?: string } = {}) => {
    const start = await app.inject({ method: 'GET', url: '/api/v1/auth/google/start' });
    if (start.statusCode !== 302 || !String(start.headers.location).startsWith('https://accounts.example')) return { start, cb: null as any };
    const u = new URL(String(start.headers.location)); const nonce = u.searchParams.get('nonce')!;
    claims = good({ nonce, ...over });
    const ck = (start.headers['set-cookie'] as string).split(';')[0];
    const cb = await app.inject({ method: 'GET', url: `/api/v1/auth/google/callback?code=abc&state=${opts.state ?? nonce}`, headers: { cookie: opts.cookie ?? ck } });
    return { start, cb, u };
  };
  const session = (cb: any) => { const s = cb.headers['set-cookie']; return (Array.isArray(s) ? s : [s]).find((x: string) => x?.startsWith('cs_session=') && !x.includes('cs_session=;')); };

  it('shows nothing until an admin sets it up', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/info' })).json()).toEqual({ enabled: false, domain: null, required: false });
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/start' })).headers.location).toBe('/login?google=not_configured');
    expect((await call('PUT', '/api/v1/google', { enabled: true, domain: 'grace.org', defaultRole: 'viewer', autoJoin: true })).statusCode).toBe(400); // no client yet
    expect((await call('PUT', '/api/v1/google', { enabled: false, domain: 'not a domain', defaultRole: 'viewer', autoJoin: true })).statusCode).toBe(400);
    expect((await call('PUT', '/api/v1/google', { enabled: false, domain: 'grace.org', defaultRole: 'owner', autoJoin: true })).statusCode).toBe(400); // owner is never a default
  });

  it('saves settings and never returns the secret', async () => {
    const r = await call('PUT', '/api/v1/google', { enabled: true, domain: '@Grace.org', defaultRole: 'editor', autoJoin: true, clientId: 'cid.apps.googleusercontent.com', clientSecret: 'GOCSPX-supersecret1234' });
    expect(r.statusCode).toBe(200); expect(r.body).not.toContain('supersecret'); expect(r.json()).toMatchObject({ enabled: true, domain: 'grace.org', defaultRole: 'editor', hasSecret: true, secretHint: '…1234', configured: true });
    expect(JSON.stringify(await ctx.d.c.orgs.findOne({}))).not.toContain('supersecret');
    expect((await call('GET', '/api/v1/google')).body).not.toContain('supersecret');
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/info' })).json()).toEqual({ enabled: true, domain: 'grace.org', required: false });
    // a blank secret keeps the saved one
    expect((await call('PUT', '/api/v1/google', { enabled: true, domain: 'grace.org', defaultRole: 'editor', autoJoin: true })).json().hasSecret).toBe(true);
  });

  it('sends people to Google with PKCE and the domain hint', async () => {
    const { u, cb } = await login();
    expect(u!.searchParams.get('client_id')).toBe('cid.apps.googleusercontent.com'); expect(u!.searchParams.get('hd')).toBe('grace.org'); expect(u!.searchParams.get('code_challenge_method')).toBe('S256'); expect(u!.searchParams.get('scope')).toBe('openid email profile');
    expect(u!.searchParams.get('redirect_uri')).toBe('http://localhost:8080/api/v1/auth/google/callback');
    expect(lastForm).toContain('code_verifier='); expect(lastForm).toContain('client_secret=GOCSPX-supersecret1234');
    expect(cb.statusCode).toBe(302);
  });

  it('creates a new account with the default role and signs it in', async () => {
    const { cb } = await login({ email: 'sam@grace.org', name: 'Sam Lee' });
    expect(cb.headers.location).toBe('/'); expect(session(cb)).toBeTruthy();
    const u = await ctx.d.c.users.findOne({ email: 'sam@grace.org' }); expect(u).toMatchObject({ name: 'Sam Lee', passwordHash: null });
    expect((await ctx.d.c.memberships.findOne({ userId: u!._id }))?.role).toBe('editor');
    const me = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie: session(cb).split(';')[0] } }); expect(me.json().user.email).toBe('sam@grace.org');
    expect(await ctx.d.c.auditLog.countDocuments({ action: 'member.joinGoogle', 'entity.name': 'sam@grace.org' })).toBe(1);
  });

  it('follows a changed default role, and never changes an existing role', async () => {
    await call('PUT', '/api/v1/google', { enabled: true, domain: 'grace.org', defaultRole: 'viewer', autoJoin: true });
    const { cb } = await login({ email: 'kim@grace.org', name: 'Kim' }); expect(session(cb)).toBeTruthy();
    expect((await ctx.d.c.memberships.findOne({ userId: (await ctx.d.c.users.findOne({ email: 'kim@grace.org' }))!._id }))?.role).toBe('viewer');
    // the owner signs in with Google and stays the owner
    const owner = await login({ email: 'o@grace.org' }); expect(session(owner.cb)).toBeTruthy();
    expect((await ctx.d.c.memberships.findOne({ userId: (await ctx.d.c.users.findOne({ email: 'o@grace.org' }))!._id }))?.role).toBe('owner');
    // a second sign-in does not add a second membership
    await login({ email: 'kim@grace.org' }); expect(await ctx.d.c.memberships.countDocuments({ userId: (await ctx.d.c.users.findOne({ email: 'kim@grace.org' }))!._id })).toBe(1);
  });

  it('turns away the wrong domain, unverified emails, and forged tokens', async () => {
    const before = await ctx.d.c.users.countDocuments({});
    const loc = async (over: object, o?: any) => String((await login(over, o)).cb.headers.location);
    expect(await loc({ email: 'x@gmail.com', hd: undefined })).toBe('/login?google=wrong_domain'); // a personal account has no hd
    expect(await loc({ email: 'x@evil.org', hd: 'grace.org' })).toBe('/login?google=wrong_domain'); // hd and address must agree
    expect(await loc({ email: 'x@grace.org', hd: 'evil.org' })).toBe('/login?google=wrong_domain');
    expect(await loc({ email: 'x@notgrace.org', hd: 'notgrace.org' })).toBe('/login?google=wrong_domain');
    expect(await loc({ email_verified: false })).toBe('/login?google=unverified');
    expect(await loc({ aud: 'someone-else' })).toBe('/login?google=bad_token');
    expect(await loc({ iss: 'https://evil.example' })).toBe('/login?google=bad_token');
    expect(await loc({ exp: 1 })).toBe('/login?google=bad_token');
    expect(await loc({ nonce: 'replayed' })).toBe('/login?google=bad_token');
    tokenOk = false; expect(await loc({})).toBe('/login?google=exchange_failed'); tokenOk = true;
    expect(await ctx.d.c.users.countDocuments({})).toBe(before);
  });

  it('rejects a callback that did not start here', async () => {
    const { start } = await login();
    const ck = (start.headers['set-cookie'] as string).split(';')[0];
    const nonce = new URL(String(start.headers.location)).searchParams.get('nonce')!;
    const noCookie = await app.inject({ method: 'GET', url: `/api/v1/auth/google/callback?code=abc&state=${nonce}` }); expect(noCookie.headers.location).toBe('/login?google=expired'); expect(session(noCookie)).toBeFalsy();
    const wrongState = await app.inject({ method: 'GET', url: '/api/v1/auth/google/callback?code=abc&state=forged', headers: { cookie: ck } }); expect(wrongState.headers.location).toBe('/login?google=expired');
    const tampered = await app.inject({ method: 'GET', url: `/api/v1/auth/google/callback?code=abc&state=${nonce}`, headers: { cookie: ck.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) } }); expect(tampered.headers.location).toBe('/login?google=expired');
    const denied = await app.inject({ method: 'GET', url: `/api/v1/auth/google/callback?error=access_denied&state=${nonce}`, headers: { cookie: ck } }); expect(denied.headers.location).toBe('/login?google=cancelled');
  });

  it('can be limited to people who already have an account', async () => {
    await call('PUT', '/api/v1/google', { enabled: true, domain: 'grace.org', defaultRole: 'viewer', autoJoin: false });
    const n = await ctx.d.c.users.countDocuments({});
    const stranger = await login({ email: 'new@grace.org' }); expect(stranger.cb.headers.location).toBe('/login?google=not_a_member'); expect(session(stranger.cb)).toBeFalsy(); expect(await ctx.d.c.users.countDocuments({})).toBe(n);
    const known = await login({ email: 'kim@grace.org' }); expect(session(known.cb)).toBeTruthy();
  });

  it('can be required: no passwords or emailed links, except for owners', async () => {
    const { hashPassword, hashToken } = await import('../src/security.js'); const { ObjectId } = await import('mongodb');
    const org = (await ctx.d.c.orgs.findOne({}))!;
    const pw = { _id: new ObjectId(), email: 'lee@grace.org', name: 'Lee', passwordHash: await hashPassword('a-long-password-1'), mfa: { enabled: false }, preferences: { theme: 'system' as const }, createdAt: new Date() };
    await ctx.d.c.users.insertOne(pw); await ctx.d.c.memberships.insertOne({ _id: new ObjectId(), userId: pw._id, orgId: org._id, role: 'editor', createdAt: new Date() });
    const lg = (email: string) => app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password: 'a-long-password-1' }, headers: json });
    expect((await lg('lee@grace.org')).statusCode).toBe(200); // not required yet
    expect((await call('PUT', '/api/v1/google', { enabled: false, domain: 'grace.org', defaultRole: 'viewer', autoJoin: true, required: true })).statusCode).toBe(400); // needs Google on
    expect((await call('PUT', '/api/v1/google', { enabled: true, domain: 'grace.org', defaultRole: 'viewer', autoJoin: false, required: true })).json().required).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/info' })).json()).toEqual({ enabled: true, domain: 'grace.org', required: true });
    const blocked = await lg('lee@grace.org'); expect(blocked.statusCode).toBe(403); expect(blocked.json().code ?? blocked.json().error?.code).toBe('google_required');
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/magic', payload: { email: 'lee@grace.org' }, headers: json })).statusCode).toBe(403);
    expect((await lg('o@grace.org')).statusCode).toBe(200); // the owner can always use a password
    expect(session((await login({ email: 'lee@grace.org' })).cb)).toBeTruthy(); // Google still works
    // a new person invited by email cannot make a password account, but can use Google and gets the invited role
    const tok = 'invite-token-1234567890'; await ctx.d.c.invitations.insertOne({ _id: new ObjectId(), orgId: org._id, email: 'ann@grace.org', role: 'admin', tokenHash: hashToken(tok), invitedBy: pw._id, expiresAt: new Date(Date.now() + 86400000), createdAt: new Date() });
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/invite/accept', payload: { token: tok, name: 'Ann', password: 'a-long-password-1' }, headers: json })).statusCode).toBe(403);
    expect(session((await login({ email: 'ann@grace.org', name: 'Ann' })).cb)).toBeTruthy(); // autoJoin is off, the invitation lets her in
    expect((await ctx.d.c.memberships.findOne({ userId: (await ctx.d.c.users.findOne({ email: 'ann@grace.org' }))!._id }))?.role).toBe('admin');
    expect((await ctx.d.c.invitations.findOne({ tokenHash: hashToken(tok) }))?.acceptedAt).toBeTruthy();
    expect((await login({ email: 'nobody@grace.org' })).cb.headers.location).toBe('/login?google=not_a_member');
    // if Google is switched off, nobody is locked out
    await call('PUT', '/api/v1/google', { enabled: false, domain: 'grace.org', defaultRole: 'viewer', autoJoin: true, required: false });
    expect((await lg('lee@grace.org')).statusCode).toBe(200);
  });

  it('stops working when switched off', async () => {
    await call('PUT', '/api/v1/google', { enabled: false, domain: 'grace.org', defaultRole: 'viewer', autoJoin: true });
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/info' })).json().enabled).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/google/start' })).headers.location).toBe('/login?google=not_configured');
  });

  it('keeps settings for admins', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/google' })).statusCode).toBe(401);
  });
});
