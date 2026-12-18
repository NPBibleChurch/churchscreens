import crypto from 'node:crypto';
import { ObjectId } from 'mongodb';
import { compileTimeline, type CompilerSlide, type CompiledTimeline } from '@churchscreens/shared';
import type { Database, ScreenDoc, CompiledDoc, RenditionDoc, OrgDoc } from '../db.js';
import type { Events } from '../events.js';

const DAY = 86_400_000;

/**
 * Turns orgs' content + schedules into the flat per-screen timeline and the list of files each screen needs.
 * Recompiles are debounced so a burst of edits makes one compile.
 */
export class Timelines {
  private timers = new Map<string, NodeJS.Timeout>();
  constructor(private d: Database, private events: Events) {}

  schedule(orgId: ObjectId | string, delayMs = 400) {
    const key = String(orgId);
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(() => { this.timers.delete(key); this.recompileOrg(key).catch((e) => console.error('recompile failed', e)); }, delayMs));
  }

  async recompileOrg(orgId: ObjectId | string): Promise<void> {
    const oid = new ObjectId(orgId);
    const screens = await this.d.c.screens.find({ orgId: oid }).toArray();
    for (const s of screens) await this.compileScreen(s);
  }

  async compileScreen(screen: ScreenDoc, now = new Date()): Promise<CompiledDoc> {
    const { c } = this.d;
    const orgId = screen.orgId;
    const org = (await c.orgs.findOne({ _id: orgId })) as OrgDoc;
    const loc = screen.locationId ? await c.locations.findOne({ _id: new ObjectId(screen.locationId) }) : null;
    const timezone = loc?.timezone || org.timezone;

    const [slideDocs, playlists, schedules] = await Promise.all([
      c.slides.find({ orgId, status: 'published', pausedAt: null }).toArray(),
      c.playlists.find({ orgId }).toArray(),
      c.schedules.find({ orgId }).toArray(),
    ]);
    const assetIds = [...new Set(slideDocs.map((s) => s.assetId))].map((i) => new ObjectId(i));
    const [assets, renditions, streamAssets] = await Promise.all([
      c.assets.find({ _id: { $in: assetIds } }).toArray(),
      c.renditions.find({ assetId: { $in: assetIds }, status: 'ready' }).sort({ createdAt: 1 }).toArray(),
      c.assets.find({ orgId, type: 'stream' }).toArray(),
    ]);
    const assetById = new Map(assets.map((a) => [String(a._id), a]));
    const rendsByAsset = new Map<string, RenditionDoc[]>();
    for (const r of renditions) { const k = String(r.assetId); (rendsByAsset.get(k) ?? rendsByAsset.set(k, []).get(k)!).push(r); }

    const used = new Map<string, RenditionDoc>();
    const hdMap: Record<string, string> = {};
    const slides: CompilerSlide[] = [];
    for (const s of slideDocs) {
      const a = assetById.get(s.assetId);
      if (!a || a.status !== 'ready') continue;
      const rs = rendsByAsset.get(String(a._id)) ?? [];
      let rendition: string | null = null;
      if (a.type === 'image' || a.type === 'video') {
        const playback = rs.filter((r) => r.kind === 'playback');
        const main = playback.find((r) => r.variant !== 'hd') ?? playback[0];
        if (!main) continue;
        rendition = `sha256:${main.sha256}`; used.set(main.sha256, main);
        const hd = playback.find((r) => r.variant === 'hd');
        if (hd) { hdMap[main.sha256] = hd.sha256; used.set(hd.sha256, hd); }
      } else if (a.type === 'url') {
        const snap = [...rs].reverse().find((r) => r.kind === 'snapshot');
        if (!snap) continue;
        rendition = `sha256:${snap.sha256}`; used.set(snap.sha256, snap);
      } else if (a.type === 'stream') {
        if (!a.source.url) continue;
      }
      const durationSec = s.durationSec ?? (a.type === 'video' && a.meta.durationSec ? Math.max(1, Math.ceil(a.meta.durationSec)) : org.settings.defaultSlideDurationSec);
      slides.push({ id: String(s._id), title: s.title, status: 'published', tags: s.tags, window: s.window as any, durationSec, fit: s.fit, kind: a.type, rendition, streamUrl: a.type === 'stream' ? a.source.url : null, assetId: s.assetId });
      void s;
    }
    const timeline: CompiledTimeline = compileTimeline({
      from: new Date(Math.floor(now.getTime() / DAY) * DAY - DAY), horizonDays: 15, timezone, screenId: String(screen._id), groupIds: screen.groupIds,
      screenDefaultPlaylistId: screen.defaultPlaylistId, orgDefaultPlaylistId: org.settings.defaultPlaylistId,
      schedules: schedules.map((x) => ({ id: String(x._id), targetType: x.targetType, targetId: x.targetId, kind: x.kind, weeklyBlocks: x.weeklyBlocks, oneTimeBlocks: x.oneTimeBlocks, priority: x.priority, name: x.name })),
      playlists: playlists.map((p) => ({ id: String(p._id), name: p.name, items: p.items, order: p.order })),
      slides, streams: streamAssets.filter((a) => a.source.url).map((a) => ({ id: String(a._id), url: a.source.url! })),
    });
    // An urgent message takes over this screen from the moment it was sent until it expires or is cleared.
    const alert = await c.alerts.findOne({ orgId, clearedAt: null, startedAt: { $lte: now }, expiresAt: { $gt: now } } as any);
    if (alert?.assetId && (!alert.screenIds || alert.screenIds.includes(String(screen._id)))) {
      const rs = await c.renditions.find({ assetId: new ObjectId(alert.assetId), kind: 'playback', status: 'ready' }).toArray();
      const main = rs.find((r) => r.variant !== 'hd') ?? rs[0]; const hd = rs.find((r) => r.variant === 'hd');
      if (main) {
        used.set(main.sha256, main); if (hd) { hdMap[main.sha256] = hd.sha256; used.set(hd.sha256, hd); }
        const from = Math.max(+alert.startedAt, Date.parse(timeline.from)); const to = Math.min(+alert.expiresAt, Date.parse(timeline.to));
        const seg: any = { from: new Date(from).toISOString(), to: new Date(to).toISOString(), level: 'screenOneTime', blockName: 'Urgent message', playlistId: `alert-${alert._id}`, playlistName: 'Urgent message', streamTakeover: null, loopSec: 10,
          sequence: [{ slideId: `alert-${alert._id}`, title: alert.title, kind: 'image', rendition: `sha256:${main.sha256}`, durationSec: 10, fit: 'cover' }] };
        const out: any[] = [];
        for (const sg of timeline.segments) {
          const a = Date.parse(sg.from); const b = Date.parse(sg.to);
          if (b <= from || a >= to) { out.push(sg); continue; }
          if (a < from) out.push({ ...sg, to: seg.from });
          if (b > to) out.push({ ...sg, from: seg.to });
        }
        out.push(seg); out.sort((x, y) => Date.parse(x.from) - Date.parse(y.from));
        timeline.segments = out;
      }
    }
    // Only ship files the timeline references.
    const referenced = new Set<string>();
    for (const seg of timeline.segments) for (const e of seg.sequence) if (e.rendition) referenced.add(e.rendition.replace('sha256:', ''));
    const assetsOut = [...referenced].flatMap((sha) => {
      const r = used.get(sha); if (!r) return [];
      const out = [{ sha256: sha, bytes: r.bytes, mime: r.mime, kind: r.kind, width: r.width, height: r.height, variant: r.variant }];
      const hd = hdMap[sha]; const hr = hd ? used.get(hd) : undefined;
      if (hr) out.push({ sha256: hd, bytes: hr.bytes, mime: hr.mime, kind: hr.kind, width: hr.width, height: hr.height, variant: 'hd' });
      return out;
    });
    const { generatedAt, ...stable } = timeline;
    void generatedAt;
    const etag = crypto.createHash('sha1').update(JSON.stringify({ stable, assetsOut, hdMap, r: screen.resolution, f: screen.frameRate, a: screen.audioEnabled, n: screen.name })).digest('hex').slice(0, 16);
    const doc: CompiledDoc = { _id: new ObjectId(), orgId, screenId: String(screen._id), etag, timeline: { ...timeline, hdMap }, assets: assetsOut, compiledAt: new Date() };
    const prev = await this.d.c.compiled.findOne({ screenId: doc.screenId });
    if (!prev || prev.etag !== etag) {
      await this.d.c.compiled.updateOne({ screenId: doc.screenId }, { $set: { orgId, etag, timeline: doc.timeline, assets: assetsOut, compiledAt: doc.compiledAt } }, { upsert: true });
      await this.events.publish({ type: 'manifest.changed', orgId: String(orgId), screenId: doc.screenId, etag });
    } else {
      await this.d.c.compiled.updateOne({ screenId: doc.screenId }, { $set: { compiledAt: doc.compiledAt } });
    }
    return doc;
  }

  async getCompiled(screen: ScreenDoc): Promise<CompiledDoc> {
    return (await this.d.c.compiled.findOne({ screenId: String(screen._id) })) ?? (await this.compileScreen(screen));
  }
}
