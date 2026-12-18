import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { SetupInput, LoginInput, Role, ThemePref } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { OrgDoc, UserDoc } from '../db.js';
import { COOKIE, HttpError, bad, requireUser, resetSingleOrgCache, setSession, userJson } from '../http.js';
import { hashPassword, hashToken, newTotpSecret, randomToken, slugify, totpUri, verifyPassword, verifyTotp } from '../security.js';
import { audit } from '../audit.js';
import { REQUIRED_MSG, googleReady, googleRequiredFor } from '../services/google.js';

export const defaultSettings = () => ({ defaultSlideDurationSec: 10, archiveAfterDays: 14, maxUploadMb: 4096, defaultPlaylistId: null as string | null });

export async function createOrg(ctx: Ctx, name: string, timezone: string): Promise<OrgDoc> {
  let slug = slugify(name); let n = 1;
  while (await ctx.d.c.orgs.findOne({ slug })) slug = `${slugify(name)}-${++n}`;
  const org: OrgDoc = { _id: new ObjectId(), name, slug, timezone, settings: defaultSettings(), createdAt: new Date() };
  await ctx.d.c.orgs.insertOne(org);
  resetSingleOrgCache();
  return org;
}

export async function orgsFor(ctx: Ctx, userId: ObjectId) {
  const ms = await ctx.d.c.memberships.find({ userId }).toArray();
  const orgs = await ctx.d.c.orgs.find({ _id: { $in: ms.map((m) => m.orgId) } }).toArray();
  return ms.map((m) => { const o = orgs.find((x) => String(x._id) === String(m.orgId))!; return o && { id: String(o._id), name: o.name, slug: o.slug, role: m.role, timezone: o.timezone }; }).filter(Boolean);
}

export async function authRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const needsSetup = async () => ctx.cfg.SELF_HOSTED && (await ctx.d.c.orgs.countDocuments({})) === 0;

  r.get('/setup/status', async () => ({ needsSetup: await needsSetup(), selfHosted: ctx.cfg.SELF_HOSTED, allowSignup: !ctx.cfg.SELF_HOSTED && ctx.cfg.ALLOW_SIGNUP }));

  r.post('/setup', { schema: { body: SetupInput }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!(await needsSetup())) throw new HttpError(409, 'This server has already been set up.', 'already_setup');
    const b = req.body;
    const org = await createOrg(ctx, b.orgName, b.timezone);
    const user: UserDoc = { _id: new ObjectId(), email: b.email.toLowerCase(), name: b.name, passwordHash: await hashPassword(b.password), mfa: { enabled: false }, preferences: { theme: 'system' }, createdAt: new Date() };
    await ctx.d.c.users.insertOne(user);
    await ctx.d.c.memberships.insertOne({ _id: new ObjectId(), userId: user._id, orgId: org._id, role: 'owner', createdAt: new Date() });
    await audit(ctx, org._id, { kind: 'user', userId: String(user._id), name: user.name }, 'org.setup', { type: 'org', id: String(org._id), name: org.name });
    setSession(app, ctx, reply, user._id);
    return { ok: true };
  });

  r.post('/auth/signup', { schema: { body: SetupInput }, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (ctx.cfg.SELF_HOSTED || !ctx.cfg.ALLOW_SIGNUP) throw new HttpError(404, 'Sign-up is not open on this server.', 'not_found');
    const b = req.body;
    if (await ctx.d.c.users.findOne({ email: b.email.toLowerCase() })) throw new HttpError(409, 'There is already an account with that email. Sign in instead.', 'exists');
    const org = await createOrg(ctx, b.orgName, b.timezone);
    const user: UserDoc = { _id: new ObjectId(), email: b.email.toLowerCase(), name: b.name, passwordHash: await hashPassword(b.password), mfa: { enabled: false }, preferences: { theme: 'system' }, createdAt: new Date() };
    await ctx.d.c.users.insertOne(user);
    await ctx.d.c.memberships.insertOne({ _id: new ObjectId(), userId: user._id, orgId: org._id, role: 'owner', createdAt: new Date() });
    setSession(app, ctx, reply, user._id);
    return { ok: true, org: { id: String(org._id), slug: org.slug } };
  });

  r.post('/auth/login', { schema: { body: LoginInput }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { email, password, totp } = req.body;
    const user = await ctx.d.c.users.findOne({ email: email.toLowerCase() });
    if (!user || !(await verifyPassword(user.passwordHash, password))) throw new HttpError(401, 'That email and password do not match.', 'bad_credentials');
    const must = await googleRequiredFor(ctx, user._id); if (must) throw new HttpError(403, REQUIRED_MSG(must), 'google_required');
    if (user.mfa?.enabled) {
      if (!totp) throw new HttpError(401, 'Enter the 6-digit code from your authenticator app.', 'totp_required');
      if (!verifyTotp(user.mfa.secret!, totp)) throw new HttpError(401, 'That code is not right. Try the next one.', 'totp_invalid');
    }
    await ctx.d.c.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    setSession(app, ctx, reply, user._id);
    return { ok: true };
  });

  r.post('/auth/logout', async (_req, reply) => { reply.clearCookie(COOKIE, { path: '/' }); return { ok: true }; });

  r.get('/auth/me', async (req) => {
    const base = { mode: { selfHosted: ctx.cfg.SELF_HOSTED, allowSignup: !ctx.cfg.SELF_HOSTED && ctx.cfg.ALLOW_SIGNUP }, needsSetup: await needsSetup() };
    const { authenticate } = await import('../http.js');
    const a = await authenticate(app, ctx, req);
    if (!a) return { ...base, user: null, orgs: [] };
    const orgs = await orgsFor(ctx, a.user._id);
    return { ...base, user: userJson(a.user), orgs, instanceAdmin: ctx.cfg.instanceAdmins.includes(a.user.email) };
  });

  r.patch('/auth/me', { preHandler: requireUser(app, ctx), schema: { body: z.object({ name: z.string().trim().min(1).max(120).optional(), theme: ThemePref.optional() }) } }, async (req) => {
    const u = req.authed!.user; const b = req.body;
    const set: any = {};
    if (b.name) set.name = b.name;
    if (b.theme) set['preferences.theme'] = b.theme;
    if (Object.keys(set).length) await ctx.d.c.users.updateOne({ _id: u._id }, { $set: set });
    return userJson((await ctx.d.c.users.findOne({ _id: u._id }))!);
  });

  r.post('/auth/password', { preHandler: requireUser(app, ctx), schema: { body: z.object({ current: z.string(), next: z.string().min(10).max(200) }) } }, async (req) => {
    const u = req.authed!.user;
    if (!(await verifyPassword(u.passwordHash, req.body.current))) throw new HttpError(401, 'Your current password is not right.', 'bad_credentials');
    await ctx.d.c.users.updateOne({ _id: u._id }, { $set: { passwordHash: await hashPassword(req.body.next) } });
    return { ok: true };
  });

  // --- Magic link ---
  r.post('/auth/magic', { schema: { body: z.object({ email: z.string().email() }) }, config: { rateLimit: { max: 5, timeWindow: '5 minutes' } } }, async (req) => {
    const user = await ctx.d.c.users.findOne({ email: req.body.email.toLowerCase() });
    const must = user ? await googleRequiredFor(ctx, user._id) : null;
    if (must) throw new HttpError(403, REQUIRED_MSG(must), 'google_required');
    if (user) {
      const token = randomToken(32);
      await ctx.d.c.loginTokens.insertOne({ _id: new ObjectId(), userId: user._id, tokenHash: hashToken(token), kind: 'magic', expiresAt: new Date(Date.now() + 15 * 60_000) });
      await ctx.mail.send(user.email, 'Your ChurchScreens sign-in link', { preheader: 'Your sign-in link works once and expires in 15 minutes.', heading: 'Sign in to ChurchScreens', paragraphs: [`Hi ${user.name}, use the button below to sign in. The link works once and expires in 15 minutes.`], button: { label: 'Sign in', url: `${ctx.cfg.PUBLIC_URL}/magic?token=${token}` }, footnote: "If you didn't ask for this, you can safely ignore this email." });
    }
    return { ok: true }; // same answer whether or not the account exists
  });
  r.post('/auth/magic/verify', { schema: { body: z.object({ token: z.string().min(10) }) }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const t = await ctx.d.c.loginTokens.findOneAndDelete({ tokenHash: hashToken(req.body.token), kind: 'magic' });
    if (!t || t.expiresAt < new Date()) throw new HttpError(400, 'That sign-in link has expired. Ask for a new one.', 'expired');
    const must = await googleRequiredFor(ctx, t.userId); if (must) throw new HttpError(403, REQUIRED_MSG(must), 'google_required');
    setSession(app, ctx, reply, t.userId);
    return { ok: true };
  });

  // --- TOTP ---
  r.post('/auth/totp/setup', { preHandler: requireUser(app, ctx) }, async (req) => {
    const u = req.authed!.user; const secret = newTotpSecret();
    await ctx.d.c.users.updateOne({ _id: u._id }, { $set: { 'mfa.pendingSecret': secret } });
    return { secret, uri: totpUri(secret, u.email) };
  });
  r.post('/auth/totp/enable', { preHandler: requireUser(app, ctx), schema: { body: z.object({ code: z.string() }) } }, async (req) => {
    const u = (await ctx.d.c.users.findOne({ _id: req.authed!.user._id }))!;
    if (!u.mfa?.pendingSecret || !verifyTotp(u.mfa.pendingSecret, req.body.code)) throw bad('That code is not right. Check the time on your phone and try again.');
    await ctx.d.c.users.updateOne({ _id: u._id }, { $set: { 'mfa.enabled': true, 'mfa.secret': u.mfa.pendingSecret, 'mfa.pendingSecret': null } });
    return { ok: true };
  });
  r.post('/auth/totp/disable', { preHandler: requireUser(app, ctx), schema: { body: z.object({ password: z.string() }) } }, async (req) => {
    const u = req.authed!.user;
    if (!(await verifyPassword(u.passwordHash, req.body.password))) throw new HttpError(401, 'That password is not right.', 'bad_credentials');
    await ctx.d.c.users.updateOne({ _id: u._id }, { $set: { 'mfa.enabled': false, 'mfa.secret': null } });
    return { ok: true };
  });

  // --- Invitations ---
  r.get('/auth/invite/:token', { schema: { params: z.object({ token: z.string() }) } }, async (req) => {
    const inv = await ctx.d.c.invitations.findOne({ tokenHash: hashToken(req.params.token), acceptedAt: { $exists: false } });
    if (!inv || inv.expiresAt < new Date()) throw new HttpError(404, 'This invitation has expired or was already used.', 'expired');
    const org = await ctx.d.c.orgs.findOne({ _id: inv.orgId });
    const existing = await ctx.d.c.users.findOne({ email: inv.email });
    return { email: inv.email, role: inv.role, orgName: org?.name, hasAccount: !!existing, googleRequired: !!org && inv.role !== 'owner' && !!org.settings.google?.required && googleReady(ctx, org), orgSlug: org?.slug };
  });
  r.post('/auth/invite/accept', { schema: { body: z.object({ token: z.string(), name: z.string().trim().min(1).max(120).optional(), password: z.string().min(10).max(200).optional() }) }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const inv = await ctx.d.c.invitations.findOne({ tokenHash: hashToken(req.body.token), acceptedAt: { $exists: false } });
    if (!inv || inv.expiresAt < new Date()) throw new HttpError(404, 'This invitation has expired or was already used.', 'expired');
    let user = await ctx.d.c.users.findOne({ email: inv.email });
    const invOrg = await ctx.d.c.orgs.findOne({ _id: inv.orgId });
    if (invOrg && inv.role !== 'owner' && invOrg.settings.google?.required && googleReady(ctx, invOrg)) throw new HttpError(403, REQUIRED_MSG(invOrg), 'google_required');
    if (!user) {
      if (!req.body.name || !req.body.password) throw bad('Add your name and a password (10 characters or more) to finish.');
      user = { _id: new ObjectId(), email: inv.email, name: req.body.name, passwordHash: await hashPassword(req.body.password), mfa: { enabled: false }, preferences: { theme: 'system' }, createdAt: new Date() };
      await ctx.d.c.users.insertOne(user);
    } else {
      // An existing account must be signed in as that person to join.
      const { authenticate } = await import('../http.js');
      const a = await authenticate(app, ctx, req);
      if (!a || String(a.user._id) !== String(user._id)) throw new HttpError(401, `Sign in as ${inv.email} first, then open this link again.`, 'unauthenticated');
    }
    await ctx.d.c.memberships.updateOne({ userId: user._id, orgId: inv.orgId }, { $setOnInsert: { _id: new ObjectId(), createdAt: new Date() }, $set: { role: inv.role, locationIds: inv.locationIds } }, { upsert: true });
    await ctx.d.c.invitations.updateOne({ _id: inv._id }, { $set: { acceptedAt: new Date() } });
    await audit(ctx, inv.orgId, { kind: 'user', userId: String(user._id), name: user.name }, 'member.joined', { type: 'user', id: String(user._id), name: user.name });
    setSession(app, ctx, reply, user._id);
    return { ok: true };
  });
}

export { Role };
