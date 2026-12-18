import { Agenda } from 'agenda';
import { MongoBackend } from '@agendajs/mongo-backend';
import { ObjectId } from 'mongodb';
import { DateTime } from 'luxon';
import { segmentAt } from '@churchscreens/shared';
import type { Ctx } from './context.js';
import type { Database } from './db.js';
import type { Config } from './config.js';
import { processAsset, recoverStuckAssets } from './services/media.js';
import { audit } from './audit.js';
import { runDigests } from './services/digest.js';
import { refreshDueBoards } from './services/board.js';
import { deliver, emitHook, type HookData } from './services/webhooks.js';
import { expireAlerts } from './services/alerts.js';

export class Jobs {
  agenda: Agenda;
  private ctx!: Ctx;
  constructor(d: Database, private cfg: Config) {
    this.agenda = new Agenda({ backend: new MongoBackend({ mongo: d.db, collection: 'agendaJobs' }), processEvery: '3 seconds', maxConcurrency: Math.max(2, cfg.WORKER_CONCURRENCY + 2) });
  }
  bind(ctx: Ctx) { this.ctx = ctx; }

  async enqueueProcess(assetId: string, delaySec = 0) {
    await this.agenda.ready;
    if (delaySec > 0) await this.agenda.schedule(new Date(Date.now() + delaySec * 1000), 'process-asset', { assetId });
    else await this.agenda.now('process-asset', { assetId });
  }
  async scheduleCapture(assetId: string, everySec: number) {
    await this.agenda.ready;
    await this.agenda.cancel({ name: 'capture-url', data: { assetId } });
    await this.agenda.schedule(new Date(Date.now() + everySec * 1000), 'capture-url', { assetId });
  }
  /** Queues one webhook message. A failed send is tried again after 30 seconds and 5 minutes, then dropped. */
  async enqueueWebhook(hookId: string, type: string, data: HookData, attempt = 1, test = false) {
    await this.agenda.ready;
    await this.agenda.now('webhook-deliver', { hookId, type, data, attempt, test });
  }
  async cancelFor(assetId: string) { await this.agenda.ready; await this.agenda.cancel({ data: { assetId } }); }

  /** Define handlers and start polling. Only called in the worker role (or web with RUN_WORKER=true). */
  async startWorker() {
    const ctx = this.ctx;
    this.agenda.define('process-asset', async (job) => { await processAsset(ctx, (job.attrs.data as any).assetId); }, { concurrency: this.cfg.WORKER_CONCURRENCY, lockLifetime: 60 * 60 * 1000 });
    this.agenda.define('calendar-boards', async () => { await refreshDueBoards(ctx); });
    this.agenda.define('webhook-deliver', async (job) => {
      const { hookId, type, data, attempt, test } = job.attrs.data as any;
      const r = await deliver(ctx, hookId, type, data, { test });
      if (!r.ok && !test && attempt < 3) await this.agenda.schedule(new Date(Date.now() + (attempt === 1 ? 30_000 : 300_000)), 'webhook-deliver', { hookId, type, data, attempt: attempt + 1, test });
    }, { concurrency: 4 });
    this.agenda.define('check-alerts', async () => { await expireAlerts(ctx); });
    this.agenda.define('weekly-digest', async () => { await runDigests(ctx); });
    this.agenda.define('recover-assets', async () => { await recoverStuckAssets(ctx); });
    this.agenda.define('capture-url', async (job) => {
      const { assetId } = job.attrs.data as any;
      const asset = await ctx.d.c.assets.findOne({ _id: new ObjectId(assetId) });
      if (!asset || asset.type !== 'url') return;
      try {
        const { captureUrl } = await import('./services/snapshot.js');
        await captureUrl(ctx, asset);
        await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { status: 'ready', error: null } });
      } catch (e: any) {
        await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { error: String(e?.message ?? e).slice(0, 300) } });
      }
      await this.scheduleCapture(assetId, asset.refreshEverySec ?? 300);
    }, { concurrency: 1 });
    this.agenda.define('check-streams', async () => { await checkStreams(ctx); });
    this.agenda.define('check-screens', async () => { await checkScreens(ctx); });
    this.agenda.define('nightly', async () => { await nightly(ctx); });
    await this.agenda.start();
    await this.agenda.every('1 minute', 'check-streams');
    await this.agenda.every('1 minute', 'check-screens');
    await this.agenda.every('1 minute', 'recover-assets');
    await this.agenda.every('1 minute', 'check-alerts');
    await this.agenda.every('15 minutes', 'weekly-digest');
    await this.agenda.every('5 minutes', 'calendar-boards');
    await this.agenda.every('0 3 * * *', 'nightly', undefined, { timezone: 'UTC' });
    // Re-arm URL captures that lost their timer.
    for (const a of await ctx.d.c.assets.find({ type: 'url' }).toArray()) {
      const pending = await ctx.d.c.assets.db.collection('agendaJobs').findOne({ name: 'capture-url', 'data.assetId': String(a._id), nextRunAt: { $ne: null } });
      if (!pending) await this.scheduleCapture(String(a._id), 5);
    }
  }
  async stop() { await this.agenda.stop(); }
}

export async function checkStreams(ctx: Ctx) {
  const streams = await ctx.d.c.assets.find({ type: 'stream' }).toArray();
  await Promise.all(streams.map(async (a) => {
    let live = false;
    try {
      const res = await fetch(a.source.url!, { signal: AbortSignal.timeout(5000), headers: { 'user-agent': 'ChurchScreens/1.0' } });
      const body = res.ok ? (await res.text()).slice(0, 2000) : '';
      live = res.ok && body.includes('#EXTM3U');
    } catch { live = false; }
    if (a.stream?.live !== live) {
      await ctx.d.c.assets.updateOne({ _id: a._id }, { $set: { stream: { live, checkedAt: new Date() }, status: 'ready' } });
      await ctx.events.publish({ type: 'asset.updated', orgId: String(a.orgId), assetId: String(a._id) });
    } else await ctx.d.c.assets.updateOne({ _id: a._id }, { $set: { 'stream.checkedAt': new Date() } });
  }));
}

/** Marks screens online/offline and alerts admins when a screen goes quiet during a scheduled block. */
export async function checkScreens(ctx: Ctx) {
  const now = Date.now();
  const screens = await ctx.d.c.screens.find({ deviceId: { $ne: null } }).toArray();
  for (const s of screens) {
    const online = !!s.lastSeen && now - s.lastSeen.getTime() < 90_000;
    const next = online ? 'online' : 'offline';
    if (s.status !== next) {
      await ctx.d.c.screens.updateOne({ _id: s._id }, { $set: { status: next, ...(online ? { outageAlertedAt: null } : {}) } });
      await ctx.events.publish({ type: 'screen.status', orgId: String(s.orgId), screenId: String(s._id), status: next });
      if (online && s.outageAlertedAt) { const org = await ctx.d.c.orgs.findOne({ _id: s.orgId }); if (org) emitHook(ctx, org, 'screen.online', { screen: s.name, path: '/screens' }); }
    }
    if (!online && s.lastSeen && now - s.lastSeen.getTime() > 2 * 60_000 && !s.outageAlertedAt) {
      const compiled = await ctx.d.c.compiled.findOne({ screenId: String(s._id) });
      const seg = compiled ? segmentAt(compiled.timeline, now) : undefined;
      if (seg && (seg.sequence.length > 0 || seg.streamTakeover)) {
        await ctx.d.c.screens.updateOne({ _id: s._id }, { $set: { outageAlertedAt: new Date() } });
        const admins = await ctx.d.c.memberships.find({ orgId: s.orgId, role: { $in: ['owner', 'admin'] } }).toArray();
        const users = await ctx.d.c.users.find({ _id: { $in: admins.map((m) => m.userId) } }).toArray();
        const mins = Math.round((now - s.lastSeen.getTime()) / 60000);
        await ctx.mail.send(users.map((u) => u.email), `${s.name} is offline`, { preheader: `${s.name} hasn't checked in for ${mins} minutes.`, heading: `${s.name} is offline`, paragraphs: [`{b}${s.name}{/b} hasn't checked in for ${mins} minutes, and it is in the middle of a scheduled block.`, 'Check that the player is running and the device is on the network.'], details: [{ label: 'Screen', value: s.name }, { label: 'Playing', value: seg.playlistName ?? 'Playlist' }, { label: 'Last seen', value: `${mins} minutes ago` }], button: { label: 'Open the dashboard', url: `${ctx.cfg.PUBLIC_URL}/` } });
        await audit(ctx, s.orgId, { kind: 'system' }, 'screen.offline', { type: 'screen', id: String(s._id), name: s.name });
        const org = await ctx.d.c.orgs.findOne({ _id: s.orgId }); if (org) emitHook(ctx, org, 'screen.offline', { screen: s.name, detail: `No check-in for ${mins} minutes.`, path: '/screens' });
      }
    }
  }
}

export async function nightly(ctx: Ctx) {
  const orgs = await ctx.d.c.orgs.find().toArray();
  for (const org of orgs) {
    // Archive slides that expired more than `archiveAfterDays` ago.
    const cutoff = DateTime.now().minus({ days: org.settings.archiveAfterDays }).toJSDate();
    const slides = await ctx.d.c.slides.find({ orgId: org._id, status: 'published', 'window.endsAt': { $type: 'string' } }).toArray();
    for (const s of slides) {
      const ends = (s.window as any).endsAt as string;
      if (new Date(ends) < cutoff) {
        await ctx.d.c.slides.updateOne({ _id: s._id }, { $set: { status: 'archived', archivedAt: new Date() } });
        await audit(ctx, org._id, { kind: 'system' }, 'slide.autoArchive', { type: 'slide', id: String(s._id), name: s.title });
      }
    }
    await ctx.timelines.recompileOrg(org._id);
  }
}
