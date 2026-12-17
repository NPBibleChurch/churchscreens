import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ObjectId } from 'mongodb';
import { ROLE_RANK, type RoleT } from '@churchscreens/shared';
import type { Ctx } from './context.js';
import type { OrgDoc, UserDoc, MembershipDoc } from './db.js';
import { hashToken } from './security.js';

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
export const bad = (m: string, code?: string) => new HttpError(400, m, code);
export const notFound = (what = 'That') => new HttpError(404, `${what} was not found.`, 'not_found');
export const forbidden = (m = 'You do not have permission to do that.') => new HttpError(403, m, 'forbidden');

export interface Authed {
  user: UserDoc;
  via: 'session' | 'token';
  tokenOrgId?: string; tokenRole?: RoleT; tokenId?: ObjectId;
}
export interface OrgAuth extends Authed { org: OrgDoc; role: RoleT; locationIds?: string[]; actor: { userId: string; name: string; kind: 'user' | 'token' } }

declare module 'fastify' {
  interface FastifyRequest { authed?: Authed; oa?: OrgAuth }
}

export const COOKIE = 'cs_session';

export async function authenticate(app: FastifyInstance, ctx: Ctx, req: FastifyRequest): Promise<Authed | null> {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer cspat_')) {
    const tok = await ctx.d.c.apiTokens.findOne({ tokenHash: hashToken(h.slice(7)) });
    if (!tok) return null;
    const user = await ctx.d.c.users.findOne({ _id: tok.userId });
    if (!user) return null;
    void ctx.d.c.apiTokens.updateOne({ _id: tok._id }, { $set: { lastUsedAt: new Date() } });
    return { user, via: 'token', tokenOrgId: String(tok.orgId), tokenRole: tok.role, tokenId: tok._id };
  }
  const raw = req.cookies?.[COOKIE];
  if (!raw) return null;
  try {
    const p = app.jwt.verify<{ uid: string }>(raw);
    const user = await ctx.d.c.users.findOne({ _id: new ObjectId(p.uid) });
    return user ? { user, via: 'session' } : null;
  } catch { return null; }
}

let singleOrg: OrgDoc | null = null;
export const resetSingleOrgCache = () => { singleOrg = null; };

export async function resolveOrg(ctx: Ctx, param?: string): Promise<OrgDoc> {
  if (param) {
    const org = /^[a-f0-9]{24}$/i.test(param) ? await ctx.d.c.orgs.findOne({ _id: new ObjectId(param) }) : await ctx.d.c.orgs.findOne({ slug: param });
    if (!org) throw notFound('That organization');
    return org;
  }
  if (!ctx.cfg.SELF_HOSTED) throw bad('This server hosts several organizations, so the organization is part of the address (/api/v1/orgs/:org/...).', 'org_required');
  if (singleOrg) return singleOrg;
  const org = await ctx.d.c.orgs.findOne({});
  if (!org) throw new HttpError(409, 'Setup is not finished yet.', 'setup_required');
  singleOrg = org;
  return org;
}

/** preHandler factory: signed-in, member of the org (in the path or the single org), role ≥ min. */
export function guard(app: FastifyInstance, ctx: Ctx, min: RoleT = 'viewer') {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    const a = await authenticate(app, ctx, req);
    if (!a) throw new HttpError(401, 'Please sign in.', 'unauthenticated');
    const param = (req.params as any)?.org as string | undefined;
    const org = await resolveOrg(ctx, param);
    if (a.via === 'token' && a.tokenOrgId !== String(org._id)) throw forbidden('This token belongs to a different organization.');
    const m = await ctx.d.c.memberships.findOne({ userId: a.user._id, orgId: org._id });
    if (!m) throw forbidden('You are not a member of this organization.');
    let role: RoleT = m.role;
    if (a.via === 'token' && a.tokenRole) role = ROLE_RANK[a.tokenRole] < ROLE_RANK[m.role] ? a.tokenRole : m.role;
    if (org.suspended) throw new HttpError(403, 'This organization is suspended.', 'suspended');
    if (ROLE_RANK[role] < ROLE_RANK[min]) throw forbidden();
    req.authed = a;
    req.oa = { ...a, org, role, locationIds: m.locationIds?.length ? m.locationIds : undefined, actor: { userId: String(a.user._id), name: a.user.name, kind: a.via === 'token' ? 'token' : 'user' } };
  };
}

export const requireUser = (app: FastifyInstance, ctx: Ctx) => async (req: FastifyRequest) => {
  const a = await authenticate(app, ctx, req);
  if (!a) throw new HttpError(401, 'Please sign in.', 'unauthenticated');
  req.authed = a;
};

export function userJson(u: UserDoc) {
  return { id: String(u._id), email: u.email, name: u.name, theme: u.preferences?.theme ?? 'system', mfaEnabled: !!u.mfa?.enabled };
}

export function setSession(app: FastifyInstance, ctx: Ctx, reply: FastifyReply, userId: ObjectId) {
  const token = app.jwt.sign({ uid: String(userId) }, { expiresIn: '30d' });
  reply.setCookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: ctx.cfg.PUBLIC_URL.startsWith('https://'), path: '/', maxAge: 30 * 24 * 3600 });
}

export const canSee = (oa: OrgAuth, locationId?: string | null) => !oa.locationIds || (locationId != null && oa.locationIds.includes(locationId));
export const isAdmin = (r: RoleT) => ROLE_RANK[r] >= ROLE_RANK.admin;
export type { MembershipDoc };
