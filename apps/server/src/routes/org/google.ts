import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Ctx } from '../../context.js';
import type { OrgDoc } from '../../db.js';
import { bad, guard, resetSingleOrgCache } from '../../http.js';
import { audit } from '../../audit.js';
import { encryptSecret, keyHint } from '../../services/secrets.js';
import { googleClient, googleRedirectUri } from '../../services/google.js';

export async function googleRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>(); const admin = guard(app, ctx, 'admin');
  const view = (org: OrgDoc) => {
    const g = org.settings.google; const c = googleClient(ctx, org);
    return { enabled: !!g?.enabled, domain: g?.domain ?? '', defaultRole: g?.defaultRole ?? 'viewer', autoJoin: g?.autoJoin ?? true, required: !!g?.required, clientId: g?.clientId ?? '', hasSecret: !!g?.secretEnc, secretHint: g?.secretHint ?? null,
      serverClient: !!(ctx.cfg.GOOGLE_CLIENT_ID && ctx.cfg.GOOGLE_CLIENT_SECRET), configured: !!c, redirectUri: googleRedirectUri(ctx) };
  };
  r.get('/google', { preHandler: admin }, async (req) => view(req.oa!.org));
  r.put('/google', { preHandler: admin, schema: { body: z.object({
    enabled: z.boolean(), domain: z.string().trim().toLowerCase().max(100).default(''),
    defaultRole: z.enum(['viewer', 'editor', 'admin']), autoJoin: z.boolean(), required: z.boolean().default(false),
    clientId: z.string().trim().max(200).optional(),
    /** Blank or missing keeps the saved secret. */
    clientSecret: z.string().trim().max(200).optional(),
    clearClient: z.boolean().optional(),
  }) } }, async (req) => {
    const { org, actor } = req.oa!; const b = req.body; const prev = org.settings.google;
    const domain = b.domain.replace(/^@/, '');
    if (domain && !/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain)) throw bad('Enter your Google Workspace domain, such as example.org.');
    const next: NonNullable<OrgDoc['settings']['google']> = { enabled: b.enabled, domain, defaultRole: b.defaultRole, autoJoin: b.autoJoin, required: b.required, clientId: prev?.clientId ?? null, secretEnc: prev?.secretEnc ?? null, secretHint: prev?.secretHint ?? null };
    if (b.clearClient) { next.clientId = null; next.secretEnc = null; next.secretHint = null; }
    if (b.clientId !== undefined && !b.clearClient) next.clientId = b.clientId || null;
    if (b.clientSecret) { next.secretEnc = encryptSecret(ctx.cfg.SESSION_SECRET, b.clientSecret); next.secretHint = keyHint(b.clientSecret); }
    const probe = { ...org, settings: { ...org.settings, google: next } };
    if (b.enabled) {
      if (!domain) throw bad('Add the domain people sign in with. Only accounts on it will be let in.');
      if (!googleClient(ctx, probe)) throw bad('Add a Google client ID and secret first.');
    }
    if (b.required && !b.enabled) throw bad('Turn on Google sign-in before requiring it.');
    await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.google': next } }); resetSingleOrgCache();
    await audit(ctx, org._id, actor, 'org.google.update', { type: 'org', id: String(org._id), name: org.name }, { enabled: b.enabled, domain, defaultRole: b.defaultRole, autoJoin: b.autoJoin, required: b.required, secretChanged: !!b.clientSecret });
    return view(probe);
  });
}
