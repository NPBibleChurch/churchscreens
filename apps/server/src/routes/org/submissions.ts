import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Ctx } from '../../context.js';
import { guard } from '../../http.js';
import { audit } from '../../audit.js';
import { randomToken } from '../../security.js';
import { resetSingleOrgCache } from '../../http.js';

/** The settings side of the public "send us a slide" link. The page people use lives in routes/submit.ts. */
export async function submissionRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const admin = guard(app, ctx, 'admin');
  const link = (org: { slug: string }, token: string) => `${ctx.cfg.PUBLIC_URL}/submit/${token}`;
  const view = async (org: any) => {
    const s = org.settings.submissions;
    const waiting = await ctx.d.c.slides.countDocuments({ orgId: org._id, status: 'pending', submitter: { $ne: null } } as any);
    return { enabled: !!s?.enabled, url: s?.token ? link(org, s.token) : null, instructions: s?.instructions ?? '', requireEmail: s?.requireEmail ?? true, waiting };
  };

  r.get('/submissions', { preHandler: admin }, async (req) => view(req.oa!.org));

  r.put('/submissions', { preHandler: admin, schema: { body: z.object({ enabled: z.boolean(), instructions: z.string().trim().max(600).nullable().optional(), requireEmail: z.boolean().optional(), newLink: z.boolean().optional() }) } }, async (req) => {
    const { org, actor } = req.oa!; const b = req.body;
    const fresh = (await ctx.d.c.orgs.findOne({ _id: org._id }))!; const prev = fresh.settings.submissions;
    const token = !prev?.token || b.newLink ? randomToken(18) : prev.token;
    await ctx.d.c.orgs.updateOne({ _id: org._id }, { $set: { 'settings.submissions': { enabled: b.enabled, token, instructions: b.instructions ?? prev?.instructions ?? null, requireEmail: b.requireEmail ?? prev?.requireEmail ?? true } } });
    resetSingleOrgCache();
    await audit(ctx, org._id, actor, b.newLink ? 'org.submissions.newLink' : 'org.submissions.update', { type: 'org', id: String(org._id), name: org.name }, { enabled: b.enabled });
    return view((await ctx.d.c.orgs.findOne({ _id: org._id }))!);
  });
}
