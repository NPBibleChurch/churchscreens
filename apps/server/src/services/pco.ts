import crypto from 'node:crypto';
import type { CalEvent, PcoOptions } from '@churchscreens/shared';
import { defaultPcoOptions, PcoOptionsSchema } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { OrgDoc } from '../db.js';
import { HttpError } from '../http.js';
import { decryptSecret, encryptSecret } from './secrets.js';

/**
 * A small read-only client for Planning Center Calendar (API v2).
 * A church connects one of two ways: OAuth (when the server has a Planning Center app configured) or a personal access token.
 * Credentials are stored encrypted on the org and never returned to the browser.
 */
export type PcoCred = { kind: 'token'; appId: string; secret: string } | { kind: 'oauth'; access: string; refresh: string; expiresAt: number };

const API_VERSION = '2022-07-07';
const AUTHORIZE = 'https://api.planningcenteronline.com/oauth/authorize';
const TTL_EVENTS = 5 * 60_000; const TTL_TAGS = 30 * 60_000;
const MAX_PAGES = 10;

export const oauthAvailable = (cfg: Ctx['cfg']) => !!(cfg.PCO_CLIENT_ID && cfg.PCO_CLIENT_SECRET);
export const redirectUri = (cfg: Ctx['cfg']) => `${cfg.PUBLIC_URL}/api/v1/pco/oauth/callback`;

export class PcoError extends HttpError { constructor(status: number, message: string, code = 'pco_failed') { super(status, message, code); } }

export const pcoOptions = (org: OrgDoc): PcoOptions => PcoOptionsSchema.parse(org.settings.pco?.options ?? defaultPcoOptions());
export const pcoConnected = (org: OrgDoc) => !!org.settings.pco?.credEnc;

function readCred(ctx: Pick<Ctx, 'cfg'>, org: OrgDoc): PcoCred | null {
  const enc = org.settings.pco?.credEnc; if (!enc) return null;
  const raw = decryptSecret(ctx.cfg.SESSION_SECRET, enc); if (!raw) return null;
  try { return JSON.parse(raw) as PcoCred; } catch { return null; }
}

// ---- OAuth state: signed, short-lived, and bound to the signed-in user and org ----
export function signState(ctx: Pick<Ctx, 'cfg'>, p: { orgId: string; userId: string }, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...p, exp: now + 10 * 60_000, n: crypto.randomBytes(8).toString('hex') })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', ctx.cfg.SESSION_SECRET).update(`pco-oauth:${body}`).digest('base64url')}`;
}
export function verifyState(ctx: Pick<Ctx, 'cfg'>, state: string, now = Date.now()): { orgId: string; userId: string } | null {
  const [body, sig] = state.split('.'); if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', ctx.cfg.SESSION_SECRET).update(`pco-oauth:${body}`).digest();
  const got = Buffer.from(sig, 'base64url'); if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return p.exp > now && p.orgId && p.userId ? { orgId: p.orgId, userId: p.userId } : null; } catch { return null; }
}
export function authorizeUrl(ctx: Pick<Ctx, 'cfg'>, state: string): string {
  const u = new URL(AUTHORIZE);
  u.search = new URLSearchParams({ client_id: ctx.cfg.PCO_CLIENT_ID!, redirect_uri: redirectUri(ctx.cfg), response_type: 'code', scope: 'calendar', state }).toString();
  return u.toString();
}

export type FetchLike = typeof fetch;
export interface PcoRuntime { fetchImpl?: FetchLike }

async function tokenRequest(ctx: Pick<Ctx, 'cfg'>, params: Record<string, string>, rt: PcoRuntime): Promise<{ access: string; refresh: string; expiresAt: number }> {
  const res = await (rt.fetchImpl ?? fetch)(`${ctx.cfg.PCO_API_URL}/oauth/token`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ ...params, client_id: ctx.cfg.PCO_CLIENT_ID, client_secret: ctx.cfg.PCO_CLIENT_SECRET }),
  }).catch(() => { throw new PcoError(502, 'Could not reach Planning Center.'); });
  const j: any = await res.json().catch(() => null);
  if (!res.ok || !j?.access_token) throw new PcoError(res.status === 400 || res.status === 401 ? 422 : 502, 'Planning Center did not accept the connection. Try connecting again.', 'pco_oauth');
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: ((j.created_at ?? Math.floor(Date.now() / 1000)) + (j.expires_in ?? 7200)) * 1000 };
}
export const exchangeCode = (ctx: Pick<Ctx, 'cfg'>, code: string, rt: PcoRuntime = {}) => tokenRequest(ctx, { grant_type: 'authorization_code', code, redirect_uri: redirectUri(ctx.cfg) }, rt);

async function saveCred(ctx: Ctx, org: OrgDoc, cred: PcoCred, prevEnc: string | undefined) {
  const enc = encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify(cred));
  // Compare-and-set: refresh tokens are single use, so only the first writer wins and the others re-read.
  const r = await ctx.d.c.orgs.updateOne({ _id: org._id, ...(prevEnc ? { 'settings.pco.credEnc': prevEnc } : {}) }, { $set: { 'settings.pco.credEnc': enc } });
  if (org.settings.pco) org.settings.pco.credEnc = enc;
  return r.modifiedCount > 0;
}

const refreshing = new Map<string, Promise<PcoCred>>();
async function freshCred(ctx: Ctx, org: OrgDoc, rt: PcoRuntime, force = false): Promise<PcoCred> {
  const cred = readCred(ctx, org);
  if (!cred) throw new PcoError(409, 'Planning Center is not connected.', 'pco_not_connected');
  if (cred.kind === 'token' || (!force && cred.expiresAt - Date.now() > 60_000)) return cred;
  const key = String(org._id);
  const inflight = refreshing.get(key); if (inflight) return inflight;
  const p = (async () => {
    try {
      const t = await tokenRequest(ctx, { grant_type: 'refresh_token', refresh_token: cred.refresh }, rt);
      const next: PcoCred = { kind: 'oauth', ...t };
      if (!(await saveCred(ctx, org, next, org.settings.pco!.credEnc))) {
        const re = await ctx.d.c.orgs.findOne({ _id: org._id }); // another process refreshed first
        const again = re ? readCred(ctx, re) : null; if (again) { org.settings.pco = re!.settings.pco; return again; }
      }
      return next;
    } catch (e) { if (e instanceof PcoError && e.code === 'pco_oauth') throw new PcoError(422, 'The Planning Center connection expired. An admin needs to connect again in Settings.', 'pco_expired'); throw e; }
    finally { refreshing.delete(key); }
  })();
  refreshing.set(key, p); return p;
}

const authHeader = (c: PcoCred) => c.kind === 'token' ? `Basic ${Buffer.from(`${c.appId}:${c.secret}`).toString('base64')}` : `Bearer ${c.access}`;

function explain(status: number): string {
  if (status === 401) return 'Planning Center rejected the credentials. Check the App ID and secret, or connect again.';
  if (status === 403) return 'These credentials cannot read Planning Center Calendar. Use a token from an account that can see the calendar.';
  if (status === 429) return 'Planning Center is limiting requests. Try again in a minute.';
  return `Planning Center returned an error (${status}).`;
}

/** GET a Calendar API path (or a full next-page URL). */
export async function pcoGet(ctx: Ctx, org: OrgDoc, pathOrUrl: string, query: Record<string, string> = {}, rt: PcoRuntime = {}, retry = true): Promise<any> {
  const cred = await freshCred(ctx, org, rt);
  const u = new URL(pathOrUrl.startsWith('http') ? pathOrUrl : `${ctx.cfg.PCO_API_URL}/calendar/v2${pathOrUrl}`);
  // Never send credentials anywhere but Planning Center.
  if (u.origin !== new URL(ctx.cfg.PCO_API_URL).origin) throw new PcoError(502, 'Planning Center sent an unexpected address.');
  for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  const res = await (rt.fetchImpl ?? fetch)(u, { headers: { authorization: authHeader(cred), 'x-pco-api-version': API_VERSION, accept: 'application/json', 'user-agent': 'ChurchScreens' }, signal: AbortSignal.timeout(25_000), redirect: 'error' })
    .catch(() => { throw new PcoError(502, 'Could not reach Planning Center.'); });
  if (res.status === 401 && cred.kind === 'oauth' && retry) { await freshCred(ctx, org, rt, true); return pcoGet(ctx, org, pathOrUrl, query, rt, false); }
  if (!res.ok) throw new PcoError(res.status === 401 || res.status === 403 ? 422 : res.status === 429 ? 429 : 502, explain(res.status));
  return res.json();
}

/** Calls the API root to learn the church's name. Used for "Test connection". */
export async function whoami(ctx: Ctx, org: OrgDoc, rt: PcoRuntime = {}): Promise<{ account: string | null }> {
  const j = await pcoGet(ctx, org, '', {}, rt);
  return { account: j?.data?.attributes?.name ?? null };
}

// ---- events ----
const cache = new Map<string, { at: number; data: any }>();
export const clearPcoCache = (orgId: unknown) => { for (const k of cache.keys()) if (k.startsWith(`${String(orgId)}:`)) cache.delete(k); };
async function cached<T>(key: string, ttl: number, force: boolean, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key); if (!force && hit && Date.now() - hit.at < ttl) return hit.data as T;
  const data = await load(); cache.set(key, { at: Date.now(), data }); return data;
}

export interface PcoTag { id: string; name: string; color: string | null }
export async function listTags(ctx: Ctx, org: OrgDoc, rt: PcoRuntime = {}, force = false): Promise<PcoTag[]> {
  return cached(`${org._id}:tags`, TTL_TAGS, force, async () => {
    const out: PcoTag[] = []; let next: string | null = '/tags?per_page=100';
    for (let i = 0; i < MAX_PAGES && next; i++) { const j: any = await pcoGet(ctx, org, next, {}, rt); for (const t of j.data ?? []) out.push({ id: String(t.id), name: String(t.attributes?.name ?? ''), color: t.attributes?.color ?? null }); next = j.links?.next ?? null; }
    return out.filter((t) => t.name).sort((a, b) => a.name.localeCompare(b.name));
  });
}
/** Ids of the events that carry a tag. */
async function eventIdsForTag(ctx: Ctx, org: OrgDoc, tagId: string, rt: PcoRuntime, force: boolean): Promise<Set<string>> {
  return cached(`${org._id}:tag-events:${tagId}`, TTL_EVENTS, force, async () => {
    const ids = new Set<string>(); let next: string | null = `/tags/${encodeURIComponent(tagId)}/events?per_page=100`;
    for (let i = 0; i < MAX_PAGES && next; i++) { const j: any = await pcoGet(ctx, org, next, {}, rt); for (const e of j.data ?? []) ids.add(String(e.id)); next = j.links?.next ?? null; }
    return ids;
  });
}

const stripHtml = (s: unknown) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export interface EventFilters { visibility: 'church-center' | 'all'; includeTagIds: string[]; excludeTagIds: string[]; excludeWords: string[] }
export const filtersFrom = (o: PcoOptions, extra?: Partial<EventFilters>): EventFilters => ({
  visibility: o.visibility,
  includeTagIds: [...o.includeTagIds, ...(extra?.includeTagIds ?? [])], excludeTagIds: [...o.excludeTagIds, ...(extra?.excludeTagIds ?? [])], excludeWords: [...o.excludeWords, ...(extra?.excludeWords ?? [])],
});

/** Upcoming, not-canceled occurrences from `now` to `until`, soonest first. */
const isoOf = (v: unknown): string | null => { if (typeof v !== 'string' || !v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

export async function listEvents(ctx: Ctx, org: OrgDoc, opts: { until: number; filters: EventFilters; force?: boolean }, rt: PcoRuntime = {}): Promise<CalEvent[]> {
  const force = !!opts.force; const f = opts.filters;
  const horizon = Math.floor(opts.until / 3_600_000); // cache key granularity
  const raw = await cached(`${org._id}:instances:${horizon}`, TTL_EVENTS, force, async () => {
    const rows: { inst: any; ev: any }[] = []; let next: string | null = '/event_instances?filter=future,not_canceled&order=starts_at&include=event&per_page=100';
    for (let i = 0; i < MAX_PAGES && next; i++) {
      const j: any = await pcoGet(ctx, org, next, {}, rt);
      const evs = new Map<string, any>((j.included ?? []).filter((x: any) => x.type === 'Event').map((x: any) => [String(x.id), x]));
      let past = false;
      for (const inst of j.data ?? []) {
        const starts = Date.parse(inst.attributes?.starts_at ?? ''); if (!Number.isFinite(starts)) continue;
        if (starts > opts.until) { past = true; break; }
        rows.push({ inst, ev: evs.get(String(inst.relationships?.event?.data?.id)) ?? null });
      }
      next = past ? null : j.links?.next ?? null;
    }
    return rows;
  });
  const include = new Set<string>(); const exclude = new Set<string>();
  if (f.includeTagIds.length) for (const t of f.includeTagIds) for (const id of await eventIdsForTag(ctx, org, t, rt, force)) include.add(id);
  for (const t of f.excludeTagIds) for (const id of await eventIdsForTag(ctx, org, t, rt, force)) exclude.add(id);
  const words = f.excludeWords.map((w) => w.toLowerCase()).filter(Boolean);
  const out: CalEvent[] = [];
  for (const { inst, ev } of raw) {
    const a = inst.attributes ?? {}; const ea = ev?.attributes ?? {}; const eventId = String(inst.relationships?.event?.data?.id ?? '');
    if (ev) {
      if (f.visibility === 'church-center' && ea.visible_in_church_center !== true) continue;
      if (ea.approval_status === 'R' || ea.approval_status === 'P') continue;
    } else if (f.visibility === 'church-center') continue;
    if (f.includeTagIds.length && !include.has(eventId)) continue;
    if (exclude.has(eventId)) continue;
    const name = stripHtml(ea.name ?? a.name); if (!name) continue;
    if (words.some((w) => name.toLowerCase().includes(w))) continue;
    // starts_at and ends_at also cover setup and teardown. The published times are the ones Church Center shows.
    const startsAt = isoOf(a.published_starts_at) ?? new Date(a.starts_at).toISOString();
    let endsAt = isoOf(a.published_ends_at) ?? isoOf(a.ends_at);
    if (endsAt && Date.parse(endsAt) < Date.parse(startsAt)) endsAt = isoOf(a.ends_at);
    out.push({
      id: String(inst.id), eventId, name, summary: stripHtml(ea.summary), startsAt, endsAt,
      allDay: !!a.all_day_event, location: stripHtml(a.location), imageUrl: ea.image_url || a.image_url || null, url: a.church_center_url || null, recurrence: stripHtml(a.compact_recurrence_description) || null,
    });
  }
  return out.sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt));
}
