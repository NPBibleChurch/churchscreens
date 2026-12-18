import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import type { OrgDoc } from '../db.js';
import { resolveOrg, setSession } from '../http.js';
import { audit } from '../audit.js';
import { GoogleLoginError, authorizeUrl, googleReady, identify, newAttempt, readAttempt, signAttempt } from '../services/google.js';

const CK = 'cs_google'; const CK_PATH = '/api/v1/auth/google';

/** Sign in with Google Workspace. Which church is decided by the page it started from; who may come in is decided by that church's domain. */
export async function googleAuthRoutes(app: FastifyInstance, ctx: Ctx) {
  const find = async (slug?: string): Promise<OrgDoc | null> => { try { return await resolveOrg(ctx, slug || undefined); } catch { return null; } };
  const prefix = (org: OrgDoc | null) => (org && !ctx.cfg.SELF_HOSTED ? `/o/${org.slug}` : '');

  // What the sign-in page needs to know: whether to show the button.
  app.get('/auth/google/info', async (req) => {
    const org = await find((req.query as any)?.org);
    const on = !!org && googleReady(ctx, org);
    return { enabled: on, domain: on ? org!.settings.google!.domain : null, required: on && !!org!.settings.google!.required };
  });

  app.get('/auth/google/start', { config: { rateLimit: { max: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const org = await find((req.query as any)?.org);
    if (!org || !googleReady(ctx, org)) return reply.redirect(`${prefix(org)}/login?google=not_configured`);
    const a = newAttempt(String(org._id));
    reply.setCookie(CK, signAttempt(ctx, a), { httpOnly: true, sameSite: 'lax', secure: ctx.cfg.PUBLIC_URL.startsWith('https://'), path: CK_PATH, maxAge: 600 });
    return reply.redirect(authorizeUrl(ctx, org, a));
  });

  app.get('/auth/google/callback', { config: { rateLimit: { max: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const a = readAttempt(ctx, req.cookies?.[CK]); reply.clearCookie(CK, { path: CK_PATH });
    const org = a && ObjectId.isValid(a.orgId) ? await ctx.d.c.orgs.findOne({ _id: new ObjectId(a.orgId) }) : null;
    const back = (code: string) => reply.redirect(`${prefix(org)}/login?google=${code}`);
    if (!a || !org || q.state !== a.nonce) return reply.redirect('/login?google=expired');
    if (q.error || !q.code) return back('cancelled');
    if (!googleReady(ctx, org)) return back('not_configured');
    try {
      const who = await identify(ctx, org, q.code, a); const g = org.settings.google!;
      let user = await ctx.d.c.users.findOne({ email: who.email });
      let member = user ? await ctx.d.c.memberships.findOne({ orgId: org._id, userId: user._id }) : null;
      // An open invitation to this church lets that person in with the role they were invited with, even when open joining is off.
      const invite = !member ? await ctx.d.c.invitations.findOne({ orgId: org._id, email: who.email, acceptedAt: { $exists: false }, expiresAt: { $gt: new Date() } }) : null;
      if (!member) {
        if (!g.autoJoin && !invite) return back('not_a_member');
        if (!user) { user = { _id: new ObjectId(), email: who.email, name: who.name, passwordHash: null, mfa: { enabled: false }, preferences: { theme: 'system' }, createdAt: new Date() }; await ctx.d.c.users.insertOne(user); }
        const role = invite?.role ?? ((['viewer', 'editor', 'admin'] as const).includes(g.defaultRole) ? g.defaultRole : 'viewer'); // the default is never owner
        await ctx.d.c.memberships.insertOne({ _id: new ObjectId(), userId: user._id, orgId: org._id, role, ...(invite?.locationIds ? { locationIds: invite.locationIds } : {}), createdAt: new Date() });
        if (invite) await ctx.d.c.invitations.updateOne({ _id: invite._id }, { $set: { acceptedAt: new Date() } });
        await audit(ctx, org._id, { userId: String(user._id), name: user.name, kind: 'user' }, 'member.joinGoogle', { type: 'user', id: String(user._id), name: user.email }, { role });
      }
      await ctx.d.c.users.updateOne({ _id: user!._id }, { $set: { lastLoginAt: new Date() } });
      setSession(app, ctx, reply, user!._id);
      return reply.redirect(`${prefix(org)}/`);
    } catch (e) {
      if (e instanceof GoogleLoginError) return back(e.code);
      req.log.error({ err: e }, 'google sign-in failed'); return back('failed');
    }
  });
}
