import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import yazl from 'yazl';
import yauzl from 'yauzl';
import type { Ctx } from '../../context.js';
import type { AssetDoc, SlideDoc } from '../../db.js';
import { HttpError, bad, guard } from '../../http.js';
import { audit } from '../../audit.js';
import { changed } from './util.js';
import { createAssetFromFile } from './assets.js';
import { assertPublicUrl } from '../../services/snapshot.js';

const FORMAT = 'churchscreens-export'; const VERSION = 1; const JSON_NAME = 'churchscreens-export.json';
const MAX_JSON = 20 * 1024 * 1024;
const LIMITS = { slides: 5000, assets: 5000, playlists: 500, screens: 500, schedules: 2000 };

const Win = z.record(z.string(), z.unknown());
const Blocks = z.array(z.record(z.string(), z.unknown())).max(500);
const Manifest = z.object({
  format: z.literal(FORMAT), version: z.number().int().max(VERSION),
  locations: z.array(z.object({ id: z.string(), name: z.string().max(120), timezone: z.string().nullable().optional() })).max(200).default([]),
  groups: z.array(z.object({ id: z.string(), name: z.string().max(120), locationId: z.string().nullable().optional() })).max(500).default([]),
  screens: z.array(z.object({ id: z.string(), name: z.string().max(120), locationId: z.string().nullable().optional(), groupIds: z.array(z.string()).default([]), resolution: z.object({ width: z.number(), height: z.number() }).default({ width: 1920, height: 1080 }),
    frameRate: z.union([z.literal(30), z.literal(60)]).default(30), audioEnabled: z.boolean().default(false), defaultPlaylistId: z.string().nullable().optional() })).max(LIMITS.screens).default([]),
  assets: z.array(z.object({ id: z.string(), type: z.enum(['image', 'video', 'stream', 'url']), name: z.string().max(120), tags: z.array(z.string().max(60)).max(50).default([]), url: z.string().max(2000).nullable().optional(), filename: z.string().max(300).nullable().optional(),
    mime: z.string().max(100).nullable().optional(), design: Win.nullable().optional(), refreshEverySec: z.number().nullable().optional(), file: z.string().max(400).nullable().optional() })).max(LIMITS.assets).default([]),
  slides: z.array(z.object({ id: z.string(), assetId: z.string(), title: z.string().max(200), kicker: z.string().max(300).nullable().optional(), durationSec: z.number().nullable().optional(), fit: z.enum(['cover', 'contain']).default('cover'),
    window: Win.default({}), tags: z.array(z.string().max(60)).max(50).default([]), status: z.enum(['draft', 'pending', 'published', 'archived']).default('draft'), paused: z.boolean().optional() })).max(LIMITS.slides).default([]),
  playlists: z.array(z.object({ id: z.string(), name: z.string().max(120), order: z.enum(['manual', 'shuffle']).default('manual'), items: z.array(z.union([z.object({ kind: z.literal('slide'), slideId: z.string() }), z.object({ kind: z.literal('tag'), tag: z.string().max(60) })])).max(2000) })).max(LIMITS.playlists).default([]),
  schedules: z.array(z.object({ targetType: z.enum(['screen', 'group']), targetId: z.string(), kind: z.enum(['weekly', 'oneTime']), name: z.string().max(120).nullable().optional(), priority: z.number().default(0), weeklyBlocks: Blocks.default([]), oneTimeBlocks: Blocks.default([]) })).max(LIMITS.schedules).default([]),
  boards: z.array(z.object({ slideId: z.string(), config: Win })).max(200).default([]),
  settings: z.object({ defaultPlaylistId: z.string().nullable().optional() }).default({}),
});

const safeName = (n: string) => path.basename(n || 'file').replace(/[^\w.\- ()]+/g, '_').slice(0, 120) || 'file';
const openZip = (p: string) => new Promise<yauzl.ZipFile>((res, rej) => yauzl.open(p, { lazyEntries: true, autoClose: false, validateEntrySizes: true }, (e, z) => (e || !z ? rej(e ?? new Error('Not a zip file.')) : res(z))));
const readEntries = (z: yauzl.ZipFile) => new Promise<Map<string, yauzl.Entry>>((res, rej) => {
  const m = new Map<string, yauzl.Entry>(); z.on('entry', (e: yauzl.Entry) => { m.set(e.fileName, e); z.readEntry(); }); z.on('end', () => res(m)); z.on('error', rej); z.readEntry();
});
const openEntry = (z: yauzl.ZipFile, e: yauzl.Entry) => new Promise<NodeJS.ReadableStream>((res, rej) => z.openReadStream(e, (err, s) => (err || !s ? rej(err ?? new Error('Could not read the file.')) : res(s))));

export async function dataRoutes(app: FastifyInstance, ctx: Ctx) {
  const admin = guard(app, ctx, 'admin');

  // ---- export ----
  app.get('/export', { preHandler: admin, config: { rateLimit: { max: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 10, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const oa = req.oa!; const org = oa.org; const media = (req.query as any)?.media !== '0';
    const c = ctx.d.c; const orgId = org._id;
    const [locations, groups, screens, assets, slides, playlists, schedules, boards] = await Promise.all([
      c.locations.find({ orgId }).toArray(), c.screenGroups.find({ orgId }).toArray(), c.screens.find({ orgId }).toArray(), c.assets.find({ orgId, tags: { $ne: 'urgent-message' } }).toArray(),
      c.slides.find({ orgId }).toArray(), c.playlists.find({ orgId }).toArray(), c.schedules.find({ orgId }).toArray(), c.boards.find({ orgId }).toArray(),
    ]);
    const origs = media ? await c.renditions.find({ orgId, kind: 'original', assetId: { $in: assets.map((a) => a._id) } }).toArray() : [];
    const origBy = new Map(origs.map((r) => [String(r.assetId), r]));
    const id = (x: { _id: ObjectId }) => String(x._id);
    const entries: { name: string; blobKey: string }[] = [];
    const manifest = {
      format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), org: { name: org.name, timezone: org.timezone },
      locations: locations.map((l) => ({ id: id(l), name: l.name, timezone: l.timezone ?? null })),
      groups: groups.map((g) => ({ id: id(g), name: g.name, locationId: g.locationId ?? null })),
      screens: screens.map((s) => ({ id: id(s), name: s.name, locationId: s.locationId ?? null, groupIds: s.groupIds, resolution: s.resolution, frameRate: s.frameRate, audioEnabled: s.audioEnabled, defaultPlaylistId: s.defaultPlaylistId ?? null })),
      assets: assets.map((a) => {
        const o = origBy.get(id(a)); let file: string | null = null;
        if (o && (a.type === 'image' || a.type === 'video')) { file = `media/${id(a)}/${safeName(a.source.filename ?? `${a.name}`)}`; entries.push({ name: file, blobKey: o.blobKey }); }
        return { id: id(a), type: a.type, name: a.name, tags: a.tags, url: a.source.url ?? null, filename: a.source.filename ?? null, mime: a.source.mime ?? null, design: a.design ?? null, refreshEverySec: a.refreshEverySec ?? null, file };
      }),
      slides: slides.map((s) => ({ id: id(s), assetId: s.assetId, title: s.title, kicker: s.kicker ?? null, durationSec: s.durationSec ?? null, fit: s.fit, window: s.window, tags: s.tags, status: s.status, paused: !!s.pausedAt })),
      playlists: playlists.map((p) => ({ id: id(p), name: p.name, order: p.order, items: p.items })),
      schedules: schedules.map((x) => ({ targetType: x.targetType, targetId: x.targetId, kind: x.kind, name: x.name ?? null, priority: x.priority, weeklyBlocks: x.weeklyBlocks, oneTimeBlocks: x.oneTimeBlocks })),
      boards: boards.map((b) => ({ slideId: b.slideId, config: b.config })),
      settings: { defaultPlaylistId: org.settings.defaultPlaylistId ?? null },
    };
    const zip = new yazl.ZipFile();
    zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), JSON_NAME);
    for (const e of entries) zip.addReadStreamLazy(e.name, { compress: false }, (cb) => { ctx.storage.createReadStream(e.blobKey).then((s) => cb(null, s), (err) => cb(err as Error, undefined as any)); });
    zip.end();
    await audit(ctx, orgId, oa.actor, 'org.export', { type: 'org', id: String(orgId), name: org.name }, { media });
    const file = `${(org.slug || 'churchscreens').replace(/[^\w-]+/g, '')}-export-${new Date().toISOString().slice(0, 10)}.zip`;
    return reply.header('Content-Type', 'application/zip').header('Content-Disposition', `attachment; filename="${file}"`).header('Cache-Control', 'no-store').send(zip.outputStream);
  });

  // ---- import ----
  app.post('/import', { preHandler: admin, config: { rateLimit: { max: ctx.cfg.NODE_ENV === 'test' ? 10_000 : 5, timeWindow: '10 minutes' } } }, async (req) => {
    const oa = req.oa!; const org = oa.org; const c = ctx.d.c; const orgId = org._id;
    if (!req.isMultipart()) throw bad('Upload the export file (a .zip).');
    await fsp.mkdir(ctx.cfg.tmpPathAbs, { recursive: true });
    let zipPath: string | null = null; let asDrafts = false;
    const cleanup: string[] = [];
    let zf: yauzl.ZipFile | null = null;
    try {
      for await (const part of req.parts({ limits: { files: 1, fields: 4 } })) {
        if (part.type === 'field') { if (part.fieldname === 'drafts') asDrafts = String(part.value) === '1'; }
        else { zipPath = path.join(ctx.cfg.tmpPathAbs, `imp-${crypto.randomBytes(8).toString('hex')}.zip`); cleanup.push(zipPath); await pipeline(part.file, fs.createWriteStream(zipPath)); }
      }
      if (!zipPath) throw bad('Choose the export file to import.');
      let entries: Map<string, yauzl.Entry>;
      try { zf = await openZip(zipPath); entries = await readEntries(zf); } catch { throw new HttpError(422, 'That is not a ChurchScreens export. Choose the .zip file you exported.', 'bad_export'); }
      const je = entries.get(JSON_NAME);
      if (!je || je.uncompressedSize > MAX_JSON) throw new HttpError(422, 'That zip does not look like a ChurchScreens export.', 'bad_export');
      const chunks: Buffer[] = []; for await (const ch of await openEntry(zf, je)) chunks.push(ch as Buffer);
      let raw: unknown; try { raw = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(422, 'The export file is damaged.', 'bad_export'); }
      const parsed = Manifest.safeParse(raw);
      if (!parsed.success) { const i = parsed.error.issues[0]; throw new HttpError(422, `The export could not be read: ${i?.path.join('.') || 'file'} ${i?.message ?? ''}`.trim(), 'bad_export'); }
      const m = parsed.data;

      const made = { locations: 0, groups: 0, screens: 0, assets: 0, slides: 0, playlists: 0, schedules: 0, boards: 0 }; const skipped: string[] = [];
      const now = new Date(); const me = oa.actor.userId;
      const loc = new Map<string, string>(); const grp = new Map<string, string>(); const scr = new Map<string, string>(); const ast = new Map<string, string>(); const sld = new Map<string, string>(); const pls = new Map<string, string>();

      // Same name, same thing: locations, groups, screens and playlists that already exist are reused, not duplicated.
      const byName = async <T extends { _id: ObjectId; name: string }>(col: any, names: string[]): Promise<Map<string, T>> => new Map((await col.find({ orgId, name: { $in: names } }).toArray() as T[]).map((x) => [x.name, x]));
      const exL = await byName<any>(c.locations, m.locations.map((l) => l.name));
      for (const l of m.locations) { const e = exL.get(l.name); if (e) loc.set(l.id, String(e._id)); else { const _id = new ObjectId(); await c.locations.insertOne({ _id, orgId, name: l.name, timezone: l.timezone ?? null, createdAt: now }); loc.set(l.id, String(_id)); made.locations++; } }
      const exG = await byName<any>(c.screenGroups, m.groups.map((g) => g.name));
      for (const g of m.groups) { const e = exG.get(g.name); if (e) grp.set(g.id, String(e._id)); else { const _id = new ObjectId(); await c.screenGroups.insertOne({ _id, orgId, name: g.name, locationId: g.locationId ? loc.get(g.locationId) ?? null : null, createdAt: now }); grp.set(g.id, String(_id)); made.groups++; } }
      const exP = await byName<any>(c.playlists, m.playlists.map((p) => p.name));
      const newPlaylists: typeof m.playlists = [];
      for (const p of m.playlists) { const e = exP.get(p.name); if (e) pls.set(p.id, String(e._id)); else { pls.set(p.id, String(new ObjectId())); newPlaylists.push(p); } }

      // Files first: each goes through the normal upload path, so it is checked and processed like any other upload.
      for (const a of m.assets) {
        try {
          if (a.type === 'url' || a.type === 'stream') {
            if (!a.url) { skipped.push(`“${a.name}” has no address.`); continue; }
            if (a.type === 'url') await assertPublicUrl(a.url, ctx.cfg.ALLOW_PRIVATE_URLS); else if (!/^https?:\/\//i.test(a.url)) throw new Error('not a web address');
            const doc: AssetDoc = { _id: new ObjectId(), orgId, type: a.type, name: a.name, source: { url: a.url }, meta: a.type === 'url' ? { width: 1920, height: 1080 } : {}, status: a.type === 'url' ? 'processing' : 'ready', progress: a.type === 'url' ? 0 : 1, error: null, tags: a.tags, ...(a.refreshEverySec ? { refreshEverySec: a.refreshEverySec } : {}), createdBy: new ObjectId(me), createdAt: now, updatedAt: now };
            await c.assets.insertOne(doc); if (a.type === 'url') await ctx.jobs.enqueueProcess(String(doc._id)); else void import('../../jobs.js').then((j) => j.checkStreams(ctx));
            ast.set(a.id, String(doc._id)); made.assets++; continue;
          }
          const entry = a.file ? entries.get(a.file) : undefined;
          if (!entry || !a.file?.startsWith('media/')) { skipped.push(`“${a.name}”: the file is not in the export.`); continue; }
          const ext = path.extname(a.file).toLowerCase(); const tmp = path.join(ctx.cfg.tmpPathAbs, `imp-${crypto.randomBytes(8).toString('hex')}${ext}`); cleanup.push(tmp);
          await pipeline(await openEntry(zf, entry) as any, fs.createWriteStream(tmp));
          const created = await createAssetFromFile(ctx, oa, { tmpPath: tmp, filename: a.filename || path.basename(a.file), mime: a.mime ?? undefined, name: a.name, tags: a.tags, quiet: true });
          if (a.design) await c.assets.updateOne({ _id: created._id }, { $set: { design: a.design } });
          await fsp.rm(tmp, { force: true });
          ast.set(a.id, String(created._id)); made.assets++;
        } catch (e: any) { skipped.push(`“${a.name}”: ${String(e?.message ?? 'could not be imported').slice(0, 160)}`); }
      }

      // Slides.
      const slideDocs: SlideDoc[] = [];
      for (const s of m.slides) {
        const assetId = ast.get(s.assetId); if (!assetId) { skipped.push(`Slide “${s.title}” needs a file that was not imported.`); continue; }
        const _id = new ObjectId(); sld.set(s.id, String(_id));
        const status = asDrafts ? (s.status === 'archived' ? 'archived' : 'draft') : s.status;
        slideDocs.push({ _id, orgId, assetId, title: s.title, kicker: s.kicker ?? null, durationSec: s.durationSec ?? null, fit: s.fit, window: s.window, tags: s.tags, status, createdBy: me, createdAt: now, updatedAt: now,
          ...(status === 'published' ? { publishedAt: now, reviewedBy: me, reviewedAt: now } : {}), ...(status === 'pending' ? { submittedBy: me, submittedAt: now } : {}), ...(status === 'archived' ? { archivedAt: now } : {}), ...(s.paused && status === 'published' ? { pausedAt: now, pausedBy: me } : {}) } as SlideDoc);
      }
      if (slideDocs.length) await c.slides.insertMany(slideDocs); made.slides = slideDocs.length;

      if (newPlaylists.length) {
        await c.playlists.insertMany(newPlaylists.map((p) => ({ _id: new ObjectId(pls.get(p.id)!), orgId, name: p.name, order: p.order, createdAt: now, updatedAt: now,
          items: p.items.flatMap((i): ({ kind: 'slide'; slideId: string } | { kind: 'tag'; tag: string })[] => (i.kind === 'tag' ? [i] : sld.has(i.slideId) ? [{ kind: 'slide', slideId: sld.get(i.slideId)! }] : [])) })));
        made.playlists = newPlaylists.length;
      }
      // Screens come in unpaired: pair them with the real displays afterwards.
      const exS = await byName<any>(c.screens, m.screens.map((s) => s.name));
      for (const s of m.screens) {
        const e = exS.get(s.name); if (e) { scr.set(s.id, String(e._id)); continue; }
        const _id = new ObjectId();
        await c.screens.insertOne({ _id, orgId, name: s.name, locationId: s.locationId ? loc.get(s.locationId) ?? null : null, groupIds: s.groupIds.map((g) => grp.get(g)).filter(Boolean) as string[], resolution: s.resolution, frameRate: s.frameRate, audioEnabled: s.audioEnabled,
          defaultPlaylistId: s.defaultPlaylistId ? pls.get(s.defaultPlaylistId) ?? null : null, deviceId: null, lastSeen: null, status: 'unpaired', createdAt: now } as any);
        scr.set(s.id, String(_id)); made.screens++;
      }
      const remapBlocks = (bs: any[]) => bs.flatMap((b) => { const pl = b.playlistId ? pls.get(String(b.playlistId)) : undefined; if (b.playlistId && !pl) return []; const sa = b.streamAssetId ? ast.get(String(b.streamAssetId)) : undefined; return [{ ...b, ...(pl ? { playlistId: pl } : {}), streamAssetId: sa ?? null }]; });
      for (const sc of m.schedules) {
        const target = (sc.targetType === 'screen' ? scr : grp).get(sc.targetId); if (!target) { skipped.push(`A schedule${sc.name ? ` “${sc.name}”` : ''} points at something that was not imported.`); continue; }
        await c.schedules.insertOne({ _id: new ObjectId(), orgId, targetType: sc.targetType, targetId: target, kind: sc.kind, ...(sc.name ? { name: sc.name } : {}), weeklyBlocks: remapBlocks(sc.weeklyBlocks), oneTimeBlocks: remapBlocks(sc.oneTimeBlocks), priority: sc.priority, createdAt: now, updatedAt: now } as any); made.schedules++;
      }
      for (const b of m.boards) {
        const slideId = sld.get(b.slideId); if (!slideId) continue;
        const cfg: any = JSON.parse(JSON.stringify(b.config)); const bg = cfg?.style?.bgAssetId; if (bg) cfg.style.bgAssetId = ast.get(String(bg)) ?? null;
        await c.boards.insertOne({ _id: new ObjectId(), orgId, slideId, config: cfg, createdBy: me, createdAt: now, updatedAt: now } as any); made.boards++;
      }
      if (!org.settings.defaultPlaylistId && m.settings.defaultPlaylistId && pls.get(m.settings.defaultPlaylistId)) await c.orgs.updateOne({ _id: orgId }, { $set: { 'settings.defaultPlaylistId': pls.get(m.settings.defaultPlaylistId) } });
      await audit(ctx, orgId, oa.actor, 'org.import', { type: 'org', id: String(orgId), name: org.name }, { ...made, skipped: skipped.length, asDrafts });
      changed(ctx, oa, 'org');
      return { ok: true, created: made, skipped };
    } finally {
      try { (zf as any)?.close(); } catch { /* already closed */ }
      await Promise.all(cleanup.map((p) => fsp.rm(p, { force: true })));
    }
  });
}
