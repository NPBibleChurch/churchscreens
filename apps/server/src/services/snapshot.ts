import dns from 'node:dns/promises';
import net from 'node:net';
import sharp from 'sharp';
import type { Ctx } from '../context.js';
import type { AssetDoc, RenditionDoc } from '../db.js';
import { ObjectId } from 'mongodb';

function isPrivateV4(a: number, b: number, c: number): boolean {
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 0 && c <= 2) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
}

/** Expands an IPv6 literal (with optional "::", embedded dotted IPv4, or zone id) into eight 16-bit groups. */
function v6Groups(input: string): number[] | null {
  let ip = input.split('%')[0].toLowerCase();
  let tail: number[] | null = null;
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (m) {
    const p = m[2].split('.').map(Number);
    if (p.some((n) => !(n >= 0 && n <= 255))) return null;
    tail = [(p[0] << 8) | p[1], (p[2] << 8) | p[3]]; ip = m[1] + '0:0';
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const parts = (h: string) => (h === '' ? [] : h.split(':'));
  const head = parts(halves[0]); const rest = halves.length === 2 ? parts(halves[1]) : [];
  const fill = 8 - head.length - rest.length;
  if (halves.length === 2 ? fill < 1 : fill !== 0) return null;
  const hex = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest];
  if (!hex.every((h) => /^[0-9a-f]{1,4}$/.test(h))) return null;
  const g = hex.map((h) => parseInt(h, 16));
  if (tail) { g[6] = tail[0]; g[7] = tail[1]; }
  return g;
}

/** True for anything that is not a plain public unicast address. IPv6 forms that carry an IPv4 address (mapped, compatible, NAT64, 6to4, Teredo) are judged by the address inside. Unparseable input counts as private. */
export function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) { const [a, b, c] = ip.split('.').map(Number); return isPrivateV4(a, b, c); }
  const g = v6Groups(ip);
  if (!g) return true;
  const v4 = (hi: number, lo: number) => isPrivateV4(hi >> 8, hi & 255, lo >> 8);
  if (g.slice(0, 5).every((x) => x === 0)) {
    if (g[5] === 0xffff) return v4(g[6], g[7]);                    // ::ffff:a.b.c.d (IPv4-mapped)
    if (g[5] === 0) return g[6] === 0 && g[7] <= 1 ? true : v4(g[6], g[7]);   // ::, ::1, and deprecated IPv4-compatible
  }
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4(g[6], g[7]);   // 64:ff9b::/96 NAT64
  if (g[0] === 0x2002) return v4(g[1], g[2]);                      // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true;                  // Teredo
  if ((g[0] & 0xfe00) === 0xfc00) return true;                     // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;   // link-local, site-local
  if ((g[0] & 0xff00) === 0xff00) return true;                     // multicast
  return false;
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
