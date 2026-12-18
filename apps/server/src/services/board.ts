import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { DateTime } from 'luxon';
import { BoardConfigSchema, type BoardConfig, type CalEvent } from '@churchscreens/shared';
import type { Ctx } from '../context.js';
import type { AssetDoc, BoardDoc, OrgDoc } from '../db.js';
import type { OrgAuth } from '../http.js';
import { createAssetFromFile, purgeAsset } from '../routes/org/assets.js';
import { boardHash, renderBoard, selectEvents, type Selection } from './boardRender.js';
import { filtersFrom, listEvents, pcoConnected, pcoOptions, type PcoRuntime } from './pco.js';

export const parseConfig = (raw: unknown): BoardConfig => BoardConfigSchema.parse(raw ?? {});

/** The image behind the list, if the church picked one. */
async function loadBg(ctx: Ctx, org: OrgDoc, assetId: string | null): Promise<{ buf: Buffer | null; key: string | null }> {
  if (!assetId || !ObjectId.isValid(assetId)) return { buf: null, key: null };
  const a = await ctx.d.c.assets.findOne({ _id: new ObjectId(assetId), orgId: org._id, type: 'image', status: 'ready' });
  if (!a) return { buf: null, key: null };
  const rends = await ctx.d.c.renditions.find({ assetId: a._id, status: 'ready' }).toArray();
  const r = rends.find((x) => x.kind === 'playback' && x.variant === 'hd') ?? rends.find((x) => x.kind === 'playback' && x.mime.startsWith('image/')) ?? rends.find((x) => x.kind === 'original');
  if (!r) return { buf: null, key: null };
  const chunks: Buffer[] = []; for await (const c of await ctx.storage.createReadStream(r.blobKey)) chunks.push(c as Buffer);
  return { buf: Buffer.concat(chunks), key: r.sha256 };
}

export interface Computed { sel: Selection; hash: string; events: CalEvent[]; png?: Buffer }

/** Fetches events and works out what the slide would show. Pass `draw` to also render it. */
export async function computeBoard(ctx: Ctx, org: OrgDoc, cfg: BoardConfig, opts: { nowMs?: number; force?: boolean; draw?: boolean; rt?: PcoRuntime } = {}): Promise<Computed> {
  const nowMs = opts.nowMs ?? Date.now(); const tz = org.timezone;
  const window = selectEvents([], cfg, nowMs, tz);
  const events = await listEvents(ctx, org, { until: window.to.toMillis(), filters: filtersFrom(pcoOptions(org), cfg.filters), force: opts.force }, opts.rt);
  const sel = selectEvents(events, cfg, nowMs, tz);
  const bg = await loadBg(ctx, org, cfg.style.bgAssetId);
  const hash = boardHash(cfg, sel, nowMs, tz, bg.key);
  if (!opts.draw) return { sel, hash, events };
  return { sel, hash, events, png: await renderBoard(cfg, sel, { tz, nowMs, bg: bg.buf }) };
}

const sysAuth = (org: OrgDoc, userId: string): OrgAuth => ({ org, role: 'admin', via: 'session', actor: { userId, name: 'Planning Center', kind: 'user' } } as OrgAuth);

/** Writes a picture to a new image asset, owned by whoever set the board up. */
export async function createBoardAsset(ctx: Ctx, org: OrgDoc, userId: string, cfg: BoardConfig, png: Buffer): Promise<AssetDoc> { return makeAsset(ctx, org, userId, cfg, png); }
async function makeAsset(ctx: Ctx, org: OrgDoc, userId: string, cfg: BoardConfig, png: Buffer): Promise<AssetDoc> {
  const tmp = path.join(ctx.cfg.tmpPathAbs, `board-${crypto.randomBytes(6).toString('hex')}.png`);
  await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true }); // with S3 storage nothing else creates it
  await fsp.writeFile(tmp, png);
  try { return await createAssetFromFile(ctx, sysAuth(org, userId), { tmpPath: tmp, filename: 'calendar.png', mime: 'image/png', name: (cfg.title || 'Calendar').slice(0, 100), tags: ['calendar-board'], quiet: true }); }
  finally { await fsp.rm(tmp, { force: true }); }
}

export async function waitReady(ctx: Ctx, id: ObjectId, ms: number): Promise<AssetDoc['status']> {
  const end = Date.now() + ms;
  for (;;) { const a = await ctx.d.c.assets.findOne({ _id: id }, { projection: { status: 1 } }); if (!a) return 'failed'; if (a.status !== 'processing' || Date.now() > end) return a.status; await new Promise((r) => setTimeout(r, 300)); }
}

const touch = (ctx: Ctx, org: OrgDoc, entity = 'slide') => { void ctx.events.publish({ type: 'data.changed', orgId: String(org._id), entity }); ctx.timelines.schedule(org._id); };

/** Points the slide at a ready asset and removes the picture it replaces. */
async function swapIn(ctx: Ctx, org: OrgDoc, board: BoardDoc, assetId: string, hash: string | null): Promise<void> {
  const slide = await ctx.d.c.slides.findOne({ _id: new ObjectId(board.slideId), orgId: org._id });
  if (!slide) return;
  const old = slide.assetId;
  await ctx.d.c.slides.updateOne({ _id: slide._id }, { $set: { assetId, updatedAt: new Date() } });
  await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { lastHash: hash, lastRenderedAt: new Date(), pendingAssetId: null, pendingHash: null, pendingSince: null, error: null } });
  if (old && old !== assetId) {
    const a = await ctx.d.c.assets.findOne({ _id: new ObjectId(old), orgId: org._id });
    const used = await ctx.d.c.slides.countDocuments({ orgId: org._id, assetId: old, _id: { $ne: slide._id } });
    if (a && a.tags.includes('calendar-board') && !used) await purgeAsset(ctx, a);
  }
  touch(ctx, org);
}

/**
 * Brings one board up to date: finishes a picture that was still processing, then checks the calendar and, only if what would
 * be shown changed, draws a new picture and swaps it in. `wait` holds the call until the new picture is ready.
 */
export async function refreshBoard(ctx: Ctx, org: OrgDoc, board: BoardDoc, opts: { force?: boolean; wait?: boolean; rt?: PcoRuntime; nowMs?: number } = {}): Promise<{ changed: boolean; eventCount: number }> {
  const cfg = parseConfig(board.config);
  if (!pcoConnected(org)) { await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { error: 'Planning Center is not connected.', lastCheckedAt: new Date() } }); return { changed: false, eventCount: 0 }; }
  try {
    if (board.pendingAssetId) {
      const pid = new ObjectId(board.pendingAssetId); const st = await waitReady(ctx, pid, opts.wait ? 20_000 : 0);
      if (st === 'ready') { await swapIn(ctx, org, board, board.pendingAssetId, board.pendingHash ?? null); board.pendingAssetId = null; board.lastHash = board.pendingHash ?? board.lastHash; }
      else if (st === 'failed' || Date.now() - +(board.pendingSince ?? 0) > 10 * 60_000) { const a = await ctx.d.c.assets.findOne({ _id: pid }); if (a) await purgeAsset(ctx, a); await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { pendingAssetId: null, pendingHash: null, pendingSince: null } }); board.pendingAssetId = null; }
      else return { changed: false, eventCount: board.eventCount ?? 0 };
    }
    const c = await computeBoard(ctx, org, cfg, { force: opts.force, nowMs: opts.nowMs, rt: opts.rt });
    const n = c.sel.total;
    // An empty calendar can pause the slide instead of showing a message.
    const slide = await ctx.d.c.slides.findOne({ _id: new ObjectId(board.slideId), orgId: org._id });
    if (!slide) { await ctx.d.c.boards.deleteOne({ _id: board._id }); return { changed: false, eventCount: 0 }; }
    if (cfg.empty.mode === 'pause' && n === 0 && slide.status === 'published' && !slide.pausedAt) { await ctx.d.c.slides.updateOne({ _id: slide._id }, { $set: { pausedAt: new Date(), pausedBy: 'calendar' } }); await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { pausedByBoard: true } }); touch(ctx, org); }
    else if (n > 0 && board.pausedByBoard) { if (slide.pausedBy === 'calendar') await ctx.d.c.slides.updateOne({ _id: slide._id }, { $set: { pausedAt: null, pausedBy: null } }); await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { pausedByBoard: false } }); touch(ctx, org); }
    if (!opts.force && c.hash === board.lastHash) { await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { lastCheckedAt: new Date(), eventCount: n, error: null } }); return { changed: false, eventCount: n }; }
    const drawn = await computeBoard(ctx, org, cfg, { force: false, nowMs: opts.nowMs, draw: true, rt: opts.rt });
    const asset = await makeAsset(ctx, org, board.createdBy, cfg, drawn.png!);
    await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { pendingAssetId: String(asset._id), pendingHash: drawn.hash, pendingSince: new Date(), lastCheckedAt: new Date(), eventCount: n, error: null } });
    board.pendingAssetId = String(asset._id); board.pendingHash = drawn.hash; board.pendingSince = new Date();
    if (opts.wait) { const st = await waitReady(ctx, asset._id, 20_000); if (st === 'ready') await swapIn(ctx, org, board, String(asset._id), drawn.hash); }
    return { changed: true, eventCount: n };
  } catch (e: any) {
    await ctx.d.c.boards.updateOne({ _id: board._id }, { $set: { error: String(e?.message ?? 'Could not update from Planning Center.').slice(0, 300), lastCheckedAt: new Date() } });
    return { changed: false, eventCount: board.eventCount ?? 0 };
  }
}

/** Run by the worker every few minutes. */
export async function refreshDueBoards(ctx: Ctx, nowMs = Date.now()): Promise<number> {
  let done = 0;
  const boards = await ctx.d.c.boards.find({}).toArray();
  for (const b of boards) {
    const cfg = parseConfig(b.config);
    const due = b.pendingAssetId || !b.lastCheckedAt || nowMs - +b.lastCheckedAt >= cfg.refreshMinutes * 60_000;
    if (!due) continue;
    const org = await ctx.d.c.orgs.findOne({ _id: b.orgId }); if (!org || org.suspended || !pcoOptions(org).boardEnabled) continue;
    const slide = await ctx.d.c.slides.findOne({ _id: new ObjectId(b.slideId) });
    if (!slide) { await ctx.d.c.boards.deleteOne({ _id: b._id }); continue; }
    if (slide.status === 'archived') continue;
    await refreshBoard(ctx, org, b, { nowMs }); done++;
  }
  return done;
}

export const eventLabel = (e: CalEvent, tz: string) => { const d = DateTime.fromISO(e.startsAt, { zone: tz }); return `${d.toFormat('ccc, LLL d')}${e.allDay ? '' : ` · ${d.toFormat('h:mm a')}`}${e.location ? ` · ${e.location}` : ''}`; };
