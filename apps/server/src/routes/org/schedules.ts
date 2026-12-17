import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ObjectId } from 'mongodb';
import { ScheduleInput } from '@churchscreens/shared';
import type { Ctx } from '../../context.js';
import { bad, guard } from '../../http.js';
import { ser } from '../../db.js';
import { audit } from '../../audit.js';
import { IdParam, changed, getOwned, toOid } from './util.js';

export async function scheduleRoutes(app: FastifyInstance, ctx: Ctx) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const any = guard(app, ctx, 'viewer'); const admin = guard(app, ctx, 'admin');

  const validate = async (orgId: ObjectId, b: z.infer<typeof ScheduleInput>) => {
    const model = b.targetType === 'screen' ? ctx.d.c.screens : ctx.d.c.screenGroups;
    if (!(await (model as any).findOne({ _id: toOid(b.targetId), orgId }))) throw bad(`That ${b.targetType} does not exist.`);
    const pids = [...b.weeklyBlocks.map((x) => x.playlistId), ...b.oneTimeBlocks.map((x) => x.playlistId)];
    if (pids.length && (await ctx.d.c.playlists.countDocuments({ _id: { $in: [...new Set(pids)].map((i) => toOid(i)) }, orgId })) !== new Set(pids).size) throw bad('One of those playlists does not exist.');
    for (const o of b.oneTimeBlocks) if (Date.parse(o.endsAt) <= Date.parse(o.startsAt)) throw bad('A one-time schedule must end after it starts.');
    for (const w of b.weeklyBlocks) if (w.start === w.end) throw bad('A block needs a start time that is different from its end time.');
  };
  const normalize = (b: z.infer<typeof ScheduleInput>) => ({ ...b, oneTimeBlocks: b.oneTimeBlocks.map((o) => ({ ...o, startsAt: new Date(o.startsAt).toISOString(), endsAt: new Date(o.endsAt).toISOString() })) });

  r.get('/schedules', { preHandler: any, schema: { querystring: z.object({ targetType: z.enum(['screen', 'group']).optional(), targetId: z.string().optional() }) } }, async (req) => {
    const f: any = { orgId: req.oa!.org._id }; if (req.query.targetType) f.targetType = req.query.targetType; if (req.query.targetId) f.targetId = req.query.targetId;
    return ser(await ctx.d.c.schedules.find(f).sort({ createdAt: 1 }).toArray());
  });
  r.post('/schedules', { preHandler: admin, schema: { body: ScheduleInput } }, async (req, reply) => {
    const oa = req.oa!; await validate(oa.org._id, req.body); const now = new Date(); const b = normalize(req.body);
    const doc = { _id: new ObjectId(), orgId: oa.org._id, ...b, createdAt: now, updatedAt: now };
    await ctx.d.c.schedules.insertOne(doc as any);
    await audit(ctx, oa.org._id, oa.actor, 'schedule.create', { type: 'schedule', id: String(doc._id), name: b.name ?? b.kind });
    changed(ctx, oa, 'schedule');
    reply.code(201); return ser(doc);
  });
  r.put('/schedules/:id', { preHandler: admin, schema: { params: IdParam, body: ScheduleInput } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.schedules, req.params.id, oa, 'That schedule'); await validate(oa.org._id, req.body);
    await ctx.d.c.schedules.updateOne({ _id: s._id }, { $set: { ...normalize(req.body), updatedAt: new Date() } } as any);
    await audit(ctx, oa.org._id, oa.actor, 'schedule.update', { type: 'schedule', id: String(s._id), name: s.name ?? s.kind });
    changed(ctx, oa, 'schedule');
    return ser(await ctx.d.c.schedules.findOne({ _id: s._id }));
  });
  r.delete('/schedules/:id', { preHandler: admin, schema: { params: IdParam } }, async (req) => {
    const oa = req.oa!; const s = await getOwned(ctx.d.c.schedules, req.params.id, oa, 'That schedule');
    await ctx.d.c.schedules.deleteOne({ _id: s._id });
    await audit(ctx, oa.org._id, oa.actor, 'schedule.delete', { type: 'schedule', id: String(s._id), name: s.name ?? s.kind });
    changed(ctx, oa, 'schedule');
    return { ok: true };
  });
}
