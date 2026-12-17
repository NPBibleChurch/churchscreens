import dns from 'node:dns/promises';
import net from 'node:net';
import sharp from 'sharp';
import type { Ctx } from '../context.js';
import type { AssetDoc, RenditionDoc } from '../db.js';
import { ObjectId } from 'mongodb';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:127.') || l.startsWith('::ffff:10.') || l.startsWith('::ffff:192.168.');
}

/** Egress guard: only public http(s) hosts. The capture container should also be firewalled to the same rule. */
export async function assertPublicUrl(raw: string, allowPrivate = false): Promise<URL> {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('That address is not a valid URL.'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https addresses can be used.');
  if (allowPrivate) return u;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((r) => r.address);
  if (!ips.length) throw new Error(`Could not find ${host}.`);
  if (ips.some(isPrivateIp)) throw new Error('That address points to a private network, so it cannot be captured.');
  return u;
}

export async function captureUrl(ctx: Ctx, asset: AssetDoc): Promise<void> {
  const url = asset.source.url!;
  const target = await assertPublicUrl(url, ctx.cfg.ALLOW_PRIVATE_URLS);
  let playwright: any;
  try { playwright = await import('playwright'); } catch { throw new Error('Screenshots need Playwright (Chromium) on the worker. It is included in the official image.'); }
  const browser = await playwright.chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    // Every request the page makes, including redirects and subresources, is checked against the same rule.
    await context.route('**/*', async (route: any) => {
      try { await assertPublicUrl(route.request().url(), ctx.cfg.ALLOW_PRIVATE_URLS); await route.continue(); } catch { await route.abort('blockedbyclient'); }
    });
    const page = await context.newPage();
    await page.goto(target.toString(), { waitUntil: 'networkidle', timeout: 30_000 }).catch(async () => { await page.waitForTimeout(1000); });
    const png: Buffer = await page.screenshot({ type: 'png' });
    const jpg = await sharp(png).jpeg({ quality: 90 }).toBuffer();
    const stored = await ctx.storage.putBuffer(jpg, '.jpg');
    const last = await ctx.d.c.renditions.find({ assetId: asset._id, kind: 'snapshot' }).sort({ createdAt: -1 }).limit(1).next();
    if (!last || last.sha256 !== stored.sha256) {
      const doc: RenditionDoc = { _id: new ObjectId(), orgId: asset.orgId, assetId: asset._id, kind: 'snapshot', blobKey: stored.blobKey, sha256: stored.sha256, bytes: stored.bytes, mime: 'image/jpeg', width: 1920, height: 1080, status: 'ready', capturedAt: new Date(), refreshEverySec: asset.refreshEverySec ?? 300, createdAt: new Date() };
      await ctx.d.c.renditions.insertOne(doc);
      const poster = await sharp(png).resize({ width: 640 }).jpeg({ quality: 80 }).toBuffer();
      await ctx.d.c.renditions.deleteMany({ assetId: asset._id, kind: 'poster' });
      const ps = await ctx.storage.putBuffer(poster, '.jpg');
      await ctx.d.c.renditions.insertOne({ _id: new ObjectId(), orgId: asset.orgId, assetId: asset._id, kind: 'poster', blobKey: ps.blobKey, sha256: ps.sha256, bytes: ps.bytes, mime: 'image/jpeg', width: 640, height: 360, status: 'ready', createdAt: new Date() });
      // keep the three most recent snapshots
      const old = await ctx.d.c.renditions.find({ assetId: asset._id, kind: 'snapshot' }).sort({ createdAt: -1 }).skip(3).toArray();
      for (const o of old) { await ctx.d.c.renditions.deleteOne({ _id: o._id }); const still = await ctx.d.c.renditions.countDocuments({ blobKey: o.blobKey }); if (!still) await ctx.storage.remove(o.blobKey).catch(() => {}); }
      ctx.timelines.schedule(asset.orgId);
    }
    await ctx.d.c.assets.updateOne({ _id: asset._id }, { $set: { meta: { width: 1920, height: 1080 } } });
  } finally { await browser.close(); }
}
