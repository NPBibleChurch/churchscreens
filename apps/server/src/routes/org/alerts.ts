import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import type { Ctx } from '../../context.js';
import type { AlertDoc } from '../../db.js';
import { bad, guard, notFound } from '../../http.js';
import { IdParam, toOid } from './util.js';
import { activeAlert, clearAlert, sendAlert } from '../../services/alerts.js';

export async function alertRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const admin = guard(app, ctx, 'admin');
  const json = (a: AlertDoc, names: Map<string, string>) => ({ id: String(a._id), title: a.title, detail: a.detail, tone: a.tone, screenIds: a.screenIds, screens: a.screenIds ? a.screenIds.map((i) => names.get(i) ?? 'A screen') : null,
    startedAt: a.startedAt.toISOString(), expiresAt: a.expiresAt.toISOString(), clearedAt: a.clearedAt?.toISOString() ?? null, by: a.createdByName, active: !a.clearedAt && a.expiresAt.getTime() > Date.now() });

  r.get('/alerts', { preHandler: any }, async (req) => {
    const orgId = req.oa!.org._id;
    const [act, recent, screens] = await Promise.all([activeAlert(ctx, orgId), ctx.d.c.alerts.find({ orgId }).sort({ startedAt: -1 }).limit(8).toArray(), ctx.d.c.screens.find({ orgId }).toArray()]);
    const names = new Map(screens.map((s) => [String(s._id), s.name]));
    return { active: act ? json(act, names) : null, recent: recent.map((a) => json(a, names)) };
  });

  // Takes over screens immediately and skips approval, so it is for admins only.
  r.post('/alerts', { preHandler: admin, schema: { body: z.object({
    title: z.string().trim().min(1, 'Write the message.').max(90), detail: z.string().trim().max(240).optional(), tone: z.enum(['urgent', 'notice', 'info']).default('urgent'),
    screenIds: z.array(z.string()).max(200).nullable().default(null), minutes: z.number().int().min(1).max(24 * 60).default(30) }) } }, async (req, reply) => {
    const oa = req.oa!; const b = req.body;
    if (b.screenIds) {
      if (!b.screenIds.length) throw bad('Choose at least one screen, or send it to all screens.');
      const n = await ctx.d.c.screens.countDocuments({ orgId: oa.org._id, _id: { $in: b.screenIds.map((i) => toOid(i, 'screen id')) } });
      if (n !== new Set(b.screenIds).size) throw notFound('One of those screens');
    }
    const a = await sendAlert(ctx, oa, { ...b, screenIds: b.screenIds ? [...new Set(b.screenIds)] : null });
    const screens = await ctx.d.c.screens.find({ orgId: oa.org._id }).toArray();
    reply.code(201);
    return json(a, new Map(screens.map((s) => [String(s._id), s.name])));
  });

  r.post('/alerts/:id/clear', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    if (!(await clearAlert(ctx, req.oa!, req.params.id))) throw notFound('That message');
    return { ok: true };
  });
  void ObjectId;
}
