import crypto from 'node:crypto';
import type { Ctx } from '../context.js';
import type { OrgDoc } from '../db.js';
import { decryptSecret } from './secrets.js';

export const googleRedirectUri = (ctx: Pick<Ctx, 'cfg'>) => `${ctx.cfg.PUBLIC_URL}/api/v1/auth/google/callback`;

/** The Google client to use for a church: the one an admin saved, else the server's. */
export function googleClient(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc): { id: string; secret: string; own: boolean } | null {
  const g = org.settings.google;
  if (g?.clientId && g.secretEnc) { const secret = decryptSecret(ctx.cfg.SESSION_SECRET, g.secretEnc); if (secret) return { id: g.clientId, secret, own: true }; }
  if (ctx.cfg.GOOGLE_CLIENT_ID && ctx.cfg.GOOGLE_CLIENT_SECRET) return { id: ctx.cfg.GOOGLE_CLIENT_ID, secret: ctx.cfg.GOOGLE_CLIENT_SECRET, own: false };
  return null;
}
export const googleReady = (ctx: Pick<Ctx, 'cfg'>, org: OrgDoc) => !!org.settings.google?.enabled && !!org.settings.google.domain && !!googleClient(ctx, org);

// ---- the sign-in attempt: signed, short-lived, kept in a cookie in the browser that started it ----
export interface Attempt { orgId: string; nonce: string; verifier: string; exp: number }
const mac = (ctx: Pick<Ctx, 'cfg'>, body: string) => crypto.createHmac('sha256', ctx.cfg.SESSION_SECRET).update(`google-login:${body}`).digest();
export function signAttempt(ctx: Pick<Ctx, 'cfg'>, a: Attempt): string { const body = Buffer.from(JSON.stringify(a)).toString('base64url'); return `${body}.${mac(ctx, body).toString('base64url')}`; }
export function readAttempt(ctx: Pick<Ctx, 'cfg'>, v: string | undefined, now = Date.now()): Attempt | null {
  const [body, sig] = (v ?? '').split('.'); if (!body || !sig) return null;
  const want = mac(ctx, body); const got = Buffer.from(sig, 'base64url'); if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { const a = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Attempt; return a.exp > now && a.orgId && a.nonce && a.verifier ? a : null; } catch { return null; }
}
export const newAttempt = (orgId: string): Attempt => ({ orgId, nonce: crypto.randomBytes(16).toString('base64url'), verifier: crypto.randomBytes(32).toString('base64url'), exp: Date.now() + 10 * 60_000 });
export const challenge = (verifier: string) => crypto.createHash('sha256').update(verifier).digest('base64url');

export function authorizeUrl(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc, a: Attempt): string {
  const g = googleClient(ctx, org)!; const u = new URL(ctx.cfg.GOOGLE_AUTH_URL);
  u.search = new URLSearchParams({ client_id: g.id, redirect_uri: googleRedirectUri(ctx), response_type: 'code', scope: 'openid email profile', state: a.nonce, nonce: a.nonce, code_challenge: challenge(a.verifier), code_challenge_method: 'S256', hd: org.settings.google!.domain, prompt: 'select_account' }).toString();
  return u.toString();
}

export interface GoogleIdentity { email: string; name: string; hd: string }
export class GoogleLoginError extends Error { constructor(public code: string, msg: string) { super(msg); } }

/**
 * Trades the code for the signed-in person and checks every claim that matters. The ID token comes straight from Google over TLS in
 * exchange for our secret and code verifier, so its signature need not be checked again (OpenID Connect Core 3.1.3.7). The claims are.
 */
export async function identify(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc, code: string, a: Attempt): Promise<GoogleIdentity> {
  const g = googleClient(ctx, org); const cfg = org.settings.google;
  if (!g || !cfg?.domain) throw new GoogleLoginError('not_configured', 'Google sign-in is not set up for this church.');
  let tok: any;
  try {
    const res = await fetch(ctx.cfg.GOOGLE_TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: g.id, client_secret: g.secret, redirect_uri: googleRedirectUri(ctx), grant_type: 'authorization_code', code_verifier: a.verifier }).toString(), signal: AbortSignal.timeout(10_000) });
    tok = await res.json().catch(() => null); if (!res.ok || !tok?.id_token) throw new Error('rejected');
  } catch { throw new GoogleLoginError('exchange_failed', 'Google did not accept that sign-in. Try again.'); }
  let c: any;
  try { c = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { throw new GoogleLoginError('bad_token', 'Google sent something unexpected. Try again.'); }
  const now = Date.now() / 1000;
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || c.aud !== g.id || !(c.exp > now) || c.nonce !== a.nonce) throw new GoogleLoginError('bad_token', 'That sign-in could not be verified. Try again.');
  const email = String(c.email ?? '').toLowerCase(); const domain = cfg.domain.toLowerCase();
  if (!email || c.email_verified !== true) throw new GoogleLoginError('unverified', 'Google has not verified that email address.');
  // A Workspace account carries `hd`. Checking it and the address both keeps personal Gmail and look-alike domains out.
  if (String(c.hd ?? '').toLowerCase() !== domain || !email.endsWith(`@${domain}`)) throw new GoogleLoginError('wrong_domain', `Only @${domain} accounts can sign in here.`);
  return { email, name: String(c.name ?? '').trim() || email.split('@')[0], hd: domain };
}

/**
 * Does signing in with a password or an emailed link have to be refused for this person? True when one of their churches requires
 * Google. Owners are exempt so a broken Google setup never locks a church out.
 */
export async function googleRequiredFor(ctx: Pick<Ctx, 'd' | 'cfg'>, userId: import('mongodb').ObjectId): Promise<OrgDoc | null> {
  const ms = await ctx.d.c.memberships.find({ userId, role: { $ne: 'owner' } }).toArray();
  if (!ms.length) return null;
  const orgs = await ctx.d.c.orgs.find({ _id: { $in: ms.map((m) => m.orgId) }, 'settings.google.required': true, 'settings.google.enabled': true }).toArray();
  return orgs.find((o) => googleReady(ctx, o)) ?? null;
}
export const REQUIRED_MSG = (o: OrgDoc) => `${o.name} requires signing in with Google. Use the Sign in with Google button.`;
