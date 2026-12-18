import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import sharp from 'sharp';
import satori from 'satori';
import type { Ctx } from '../context.js';
import type { AlertDoc, OrgDoc } from '../db.js';
import type { OrgAuth } from '../http.js';
import { HttpError } from '../http.js';
import { audit } from '../audit.js';
import { createAssetFromFile, purgeAsset } from '../routes/org/assets.js';
import { H, W, el, loadFonts, onColor, rgba, type Node } from './boardRender.js';
import { waitReady } from './board.js';
import { emitHook } from './webhooks.js';

export const TONES = { urgent: { bg: '#a3201a', label: 'Urgent' }, notice: { bg: '#f2a93b', label: 'Notice' }, info: { bg: '#123b30', label: 'Please note' } } as const;

/** Draws the message full screen: a colored background, a small label, the message in large type and an optional second line. */
export async function renderAlert(title: string, detail: string, tone: keyof typeof TONES): Promise<Buffer> {
  const bg = TONES[tone].bg; const fg = onColor(bg); const M = 120;
  const size = title.length <= 28 ? 170 : title.length <= 60 ? 140 : 108;
  const kids: (Node | null)[] = [
    el({ alignSelf: 'center', padding: 0, marginBottom: 56, fontSize: 38, fontWeight: 700, letterSpacing: 6, textTransform: 'uppercase', color: fg, background: rgba(fg, 0.16), paddingLeft: 36, paddingRight: 36, paddingTop: 14, paddingBottom: 14, borderRadius: 999 }, TONES[tone].label),
    el({ fontSize: size, fontWeight: 800, lineHeight: 1.08, textAlign: 'center', justifyContent: 'center', color: fg, width: W - 2 * M, lineClamp: 3 } as any, title),
    detail.trim() ? el({ fontSize: 64, fontWeight: 500, lineHeight: 1.25, textAlign: 'center', justifyContent: 'center', color: rgba(fg, 0.92), marginTop: 48, width: W - 2 * M - 120, lineClamp: 4 } as any, detail.trim()) : null,
  ];
  const root = el({ width: W, height: H, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', background: bg, fontFamily: 'Inter' }, kids.filter(Boolean) as Node[]);
  const svg = await satori(root as any, { width: W, height: H, fonts: await loadFonts() });
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export const activeAlert = (ctx: Ctx, orgId: ObjectId, now = new Date()) =>
  ctx.d.c.alerts.findOne({ orgId, clearedAt: null, startedAt: { $lte: now }, expiresAt: { $gt: now } } as any);

export async function sendAlert(ctx: Ctx, oa: OrgAuth, b: { title: string; detail?: string; tone: keyof typeof TONES; screenIds: string[] | null; minutes: number }): Promise<AlertDoc> {
  const png = await renderAlert(b.title, b.detail ?? '', b.tone);
  const tmp = path.join(ctx.cfg.tmpPathAbs, `alert-${crypto.randomBytes(6).toString('hex')}.png`);
  await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true }); await fsp.writeFile(tmp, png);
  let asset;
  try { asset = await createAssetFromFile(ctx, oa, { tmpPath: tmp, filename: 'urgent-message.png', mime: 'image/png', name: `Urgent: ${b.title}`.slice(0, 100), tags: ['urgent-message'], quiet: true }); }
  finally { await fsp.rm(tmp, { force: true }); }
  if ((await waitReady(ctx, asset._id, 25_000)) !== 'ready') { await purgeAsset(ctx, asset); throw new HttpError(503, 'The message could not be prepared in time. Try again.', 'not_ready'); }
  const now = new Date(); const org = oa.org;
  // One message at a time: a new one replaces whatever is showing.
  const prior = await ctx.d.c.alerts.find({ orgId: org._id, clearedAt: null, expiresAt: { $gt: now } } as any).toArray();
  if (prior.length) await ctx.d.c.alerts.updateMany({ _id: { $in: prior.map((p) => p._id) } }, { $set: { clearedAt: now } });
  const doc: AlertDoc = { _id: new ObjectId(), orgId: org._id, title: b.title, detail: b.detail ?? '', tone: b.tone, screenIds: b.screenIds, assetId: String(asset._id), startedAt: now, expiresAt: new Date(now.getTime() + b.minutes * 60_000), clearedAt: null, createdBy: oa.actor.userId, createdByName: oa.actor.name };
  await ctx.d.c.alerts.insertOne(doc);
  await audit(ctx, org._id, oa.actor, 'alert.send', { type: 'alert', id: String(doc._id), name: b.title }, { tone: b.tone, minutes: b.minutes, screens: b.screenIds?.length ?? 'all' });
  let where = '';
  if (b.screenIds) { const ss = await ctx.d.c.screens.find({ _id: { $in: b.screenIds.map((i) => new ObjectId(i)) }, orgId: org._id }).toArray(); where = ss.map((s) => s.name).join(', '); }
  emitHook(ctx, org, 'alert.sent', { title: b.title, detail: b.detail ?? '', by: oa.actor.name, screen: where || 'All screens', path: '/screens' });
  void ctx.events.publish({ type: 'data.changed', orgId: String(org._id), entity: 'alert' }); ctx.timelines.schedule(org._id, 50);
  return doc;
}

export async function clearAlert(ctx: Ctx, oa: OrgAuth, id: string): Promise<boolean> {
  const a = await ctx.d.c.alerts.findOne({ _id: new ObjectId(id), orgId: oa.org._id }); if (!a) return false;
  if (!a.clearedAt) { await ctx.d.c.alerts.updateOne({ _id: a._id }, { $set: { clearedAt: new Date() } }); await audit(ctx, oa.org._id, oa.actor, 'alert.clear', { type: 'alert', id, name: a.title }); }
  void ctx.events.publish({ type: 'data.changed', orgId: String(oa.org._id), entity: 'alert' }); ctx.timelines.schedule(oa.org._id, 50);
  return true;
}

/** Removes the pictures of messages that ended, once screens have had a minute to move on. Keeps a short history. */
export async function expireAlerts(ctx: Ctx) {
  const cutoff = new Date(Date.now() - 60_000);
  const done = await ctx.d.c.alerts.find({ assetId: { $ne: null }, $or: [{ expiresAt: { $lt: cutoff } }, { clearedAt: { $lt: cutoff } }] } as any).toArray();
  for (const a of done) {
    const asset = a.assetId ? await ctx.d.c.assets.findOne({ _id: new ObjectId(a.assetId) }) : null;
    if (asset) await purgeAsset(ctx, asset);
    await ctx.d.c.alerts.updateOne({ _id: a._id }, { $set: { assetId: null } });
  }
  await ctx.d.c.alerts.deleteMany({ expiresAt: { $lt: new Date(Date.now() - 30 * 86_400_000) } });
}
export type { OrgDoc };
