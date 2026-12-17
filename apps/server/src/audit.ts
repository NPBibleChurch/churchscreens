import { ObjectId } from 'mongodb';
import type { Ctx } from './context.js';
import type { AuditDoc } from './db.js';

export async function audit(ctx: Pick<Ctx, 'd'>, orgId: ObjectId | string, actor: AuditDoc['actor'], action: string, entity: AuditDoc['entity'], diff?: unknown) {
  await ctx.d.c.auditLog.insertOne({ _id: new ObjectId(), orgId: new ObjectId(orgId), actor, action, entity, diff, at: new Date() } as AuditDoc);
}
