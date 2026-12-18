import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import { ROLE_RANK } from '@churchscreens/shared';
import { authenticate, resetSingleOrgCache } from '../http.js';
import { audit } from '../audit.js';
import { clearPcoCache, exchangeCode, verifyState, whoami } from '../services/pco.js';
import { encryptSecret } from '../services/secrets.js';

/**
 * Where Planning Center sends the browser after an admin approves the connection. One address serves every church, because the
 * church is in the signed `state`. Only a signed-in admin of that church, using the same session that started it, can finish.
 */
export async function pcoOauthRoutes(app: FastifyInstance, ctx: Ctx) {
  app.get('/pco/oauth/callback', async (req, reply) => {
    const q = req.query as { code?: string; state?: string; error?: string };
    const st = q.state ? verifyState(ctx, q.state) : null;
    const org = st && ObjectId.isValid(st.orgId) ? await ctx.d.c.orgs.findOne({ _id: new ObjectId(st.orgId) }) : null;
    const back = (flag: string) => reply.redirect(`${org && !ctx.cfg.SELF_HOSTED ? `/o/${org.slug}` : ''}/settings/planning-center?pco=${flag}`);
    if (!st || !org) return reply.code(400).type('text/plain').send('This connection link is invalid or has expired. Start again from Settings.');
    const a = await authenticate(app, ctx, req);
    if (!a || a.via !== 'session' || String(a.user._id) !== st.userId) return reply.code(401).type('text/plain').send('Sign in to ChurchScreens in this browser, then connect again from Settings.');
    const m = await ctx.d.c.memberships.findOne({ orgId: org._id, userId: a.user._id });
    if (!m || ROLE_RANK[m.role] < ROLE_RANK.admin) return reply.code(403).type('text/plain').send('Only an owner or admin can connect Planning Center.');
    if (q.error || !q.code) return back('denied');
    try {
      const t = await exchangeCode(ctx, q.code);
      const credEnc = encryptSecret(ctx.cfg.SESSION_SECRET, JSON.stringify({ kind: 'oauth', ...t }));
      const probe = { ...org, settings: { ...org.settings, pco: { kind: 'oauth' as const, credEnc, hint: 'Connected with Planning Center', connectedAt: new Date(), options: org.settings.pco?.options ?? {} } } };
      const who = await whoami(ctx, probe);
      await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.pco': { ...probe.settings.pco, account: who.account } } });
      resetSingleOrgCache(); clearPcoCache(org._id);
      await audit(ctx, org._id, { userId: String(a.user._id), name: a.user.name, kind: 'user' }, 'org.pco.connect', { type: 'org', id: String(org._id), name: org.name }, { kind: 'oauth' });
      return back('connected');
    } catch { return back('failed'); }
  });
}
