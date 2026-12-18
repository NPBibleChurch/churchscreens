import { ObjectId, type Collection, type Document, type WithId } from 'mongodb';
import { z } from 'zod';
import type { Ctx } from '../../context.js';
import type { OrgAuth } from '../../http.js';
import { bad, notFound } from '../../http.js';
import { signAsset } from '../../security.js';

export const IdParam = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/i, 'Not a valid id') });
export const OrgParam = z.object({ org: z.string().optional() });
export const toOid = (v: string, what = 'id') => { if (!/^[a-f0-9]{24}$/i.test(v)) throw bad(`Not a valid ${what}.`); return new ObjectId(v); };

/** Signed, time-limited URL for a blob: lets <img>/<video> tags load media without sending cookies. */
export function blobUrl(ctx: Ctx, sha256: string, ttlSec = 24 * 3600): string {
  // Round the expiry to a fixed window so the same file keeps the same URL between API responses. A URL that changed on every
  // response made the browser re-download every thumbnail whenever a list refreshed. The link stays valid for at least half of ttlSec.
  const win = Math.floor(ttlSec / 2);
  const exp = (Math.floor(Date.now() / 1000 / win) + 2) * win;
  return `/blob/${sha256}?exp=${exp}&sig=${signAsset(ctx.cfg.SESSION_SECRET, sha256, exp)}`;
}

export async function orgStorageBytes(ctx: Ctx, orgId: ObjectId): Promise<{ total: number; byKind: Record<string, number> }> {
  const rows = await ctx.d.c.renditions.aggregate<{ _id: string; bytes: number }>([{ $match: { orgId } }, { $group: { _id: '$kind', bytes: { $sum: '$bytes' } } }]).toArray();
  const byKind: Record<string, number> = {};
  let total = 0;
  for (const r of rows) { byKind[r._id] = r.bytes; total += r.bytes; }
  return { total, byKind };
}

export const changed = (ctx: Ctx, oa: OrgAuth, entity: string, recompile = true) => {
  void ctx.events.publish({ type: 'data.changed', orgId: String(oa.org._id), entity });
  if (recompile) ctx.timelines.schedule(oa.org._id);
};

export async function getOwned<D extends Document>(col: Collection<D>, id: string, oa: OrgAuth, what: string): Promise<WithId<D>> {
  const doc = await col.findOne({ _id: toOid(id), orgId: oa.org._id } as any);
  if (!doc) throw notFound(what);
  return doc as WithId<D>;
}
