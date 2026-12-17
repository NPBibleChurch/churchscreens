import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../context.js';
import { HttpError, requireUser } from '../http.js';
import { createOrg, orgsFor } from './auth.js';
import { orgStorageBytes } from './org/util.js';

/** Multi-tenant only: list/create organizations and the instance-admin console. 404 when self-hosted. */
export async function orgsRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const user = requireUser(app, ctx);
  const multi = async () => { if (ctx.cfg.SELF_HOSTED) throw new HttpError(404, 'Not found.', 'not_found'); };
  const instanceAdmin = async (req: any) => { await user(req); if (!ctx.cfg.instanceAdmins.includes(req.authed.user.email)) throw new HttpError(403, 'Only instance admins can do that.', 'forbidden'); };

  r.get('/orgs', { preHandler: [multi, user] }, async (req) => orgsFor(ctx, req.authed!.user._id));
  r.post('/orgs', { preHandler: [multi, user], schema: { body: z.object({ name: z.string().trim().min(2).max(120), timezone: z.string().default('America/Chicago') }) } }, async (req) => {
    if (!ctx.cfg.ALLOW_SIGNUP && !ctx.cfg.instanceAdmins.includes(req.authed!.user.email)) throw new HttpError(403, 'Creating organizations is turned off on this server.', 'forbidden');
    const org = await createOrg(ctx, req.body.name, req.body.timezone);
    await ctx.d.c.memberships.insertOne({ _id: new ObjectId(), userId: req.authed!.user._id, orgId: org._id, role: 'owner', createdAt: new Date() });
    return { id: String(org._id), slug: org.slug, name: org.name };
  });

  r.get('/admin/orgs', { preHandler: [multi, instanceAdmin] }, async () => {
    const orgs = await ctx.d.c.orgs.find().sort({ name: 1 }).toArray();
    return Promise.all(orgs.map(async (o) => ({ id: String(o._id), name: o.name, slug: o.slug, suspended: !!o.suspended, quotas: o.quotas ?? {}, members: await ctx.d.c.memberships.countDocuments({ orgId: o._id }), screens: await ctx.d.c.screens.countDocuments({ orgId: o._id }), storageBytes: (await orgStorageBytes(ctx, o._id)).total, createdAt: o.createdAt.toISOString() })));
  });
  r.patch('/admin/orgs/:id', { preHandler: [multi, instanceAdmin], schema: { params: z.object({ id: z.string() }), body: z.object({ suspended: z.boolean().optional(), storageBytes: z.number().int().min(0).nullable().optional(), screens: z.number().int().min(0).nullable().optional() }) } }, async (req) => {
    const set: any = {}; const b = req.body;
    if (b.suspended !== undefined) set.suspended = b.suspended;
    if (b.storageBytes !== undefined) set['quotas.storageBytes'] = b.storageBytes;
    if (b.screens !== undefined) set['quotas.screens'] = b.screens;
    await ctx.d.c.orgs.updateOne({ _id: new ObjectId(req.params.id) }, { $set: set });
    return { ok: true };
  });
}
