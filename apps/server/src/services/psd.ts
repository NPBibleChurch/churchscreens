import fsp from 'node:fs/promises';
import sharp from 'sharp';
import { initializeCanvas, readPsd } from 'ag-psd';

// ag-psd only needs a canvas factory for features we skip; with useImageData it works on plain pixel buffers.
const px = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
initializeCanvas(((w: number, h: number) => ({ width: w, height: h, getContext: () => ({ createImageData: px, putImageData() {}, getImageData: () => null }) })) as any, px as any);

const MAX_PIXELS = 100_000_000;
const MAX_LAYERS = 400;

export function isPsd(filename?: string) { return !!filename && /\.psd$/i.test(filename); }

type Img = { width: number; height: number; data: ArrayLike<number> & { length: number } };
/** 16- and 32-bit documents hand back wider samples; squeeze them to 8 bits per channel. */
function to8(a: ArrayLike<number>): Uint8Array | Uint8ClampedArray {
  if (a instanceof Uint8Array || a instanceof Uint8ClampedArray) return a;
  const out = new Uint8Array(a.length); const f = a instanceof Float32Array;
  for (let i = 0; i < a.length; i++) out[i] = f ? Math.max(0, Math.min(255, Math.round(a[i] * 255))) : a[i] >> 8;
  return out;
}
type Layer = { name?: string; left?: number; top?: number; right?: number; bottom?: number; opacity?: number; blendMode?: string; hidden?: boolean; clipping?: boolean; imageData?: Img; children?: Layer[]; mask?: { left?: number; top?: number; right?: number; bottom?: number; defaultColor?: number; disabled?: boolean; imageData?: Img } };

const BLEND: Record<string, string> = {
  multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten', 'color dodge': 'colour-dodge', 'color burn': 'colour-burn',
  'hard light': 'hard-light', 'soft light': 'soft-light', difference: 'difference', exclusion: 'exclusion', 'linear dodge': 'add',
};

/** Copies the part of a layer that lies inside the canvas into its own buffer, applying layer opacity, the layer mask and (for clipped layers) the base layer's shape. */
function prepare(l: Layer, W: number, H: number, separate: boolean, clipTo?: { x0: number; y0: number; x1: number; y1: number; alpha: Uint8Array }) {
  const img0 = l.imageData; if (!img0) return null;
  const img = { width: img0.width, height: img0.height, data: to8(img0.data) };
  const left = l.left ?? 0; const top = l.top ?? 0;
  const x0 = Math.max(0, left); const y0 = Math.max(0, top); const x1 = Math.min(W, left + img.width); const y1 = Math.min(H, top + img.height);
  if (x1 <= x0 || y1 <= y0) return null;
  const w = x1 - x0; const h = y1 - y0; const out = Buffer.alloc(w * h * 4); const k = separate ? new Float32Array(w * h) : undefined;
  const op = Math.max(0, Math.min(1, l.opacity ?? 1));
  const m = l.mask && !l.mask.disabled && l.mask.imageData ? { ...l.mask, imageData: { width: l.mask.imageData.width, height: l.mask.imageData.height, data: to8(l.mask.imageData.data) } } : null;
  const mDef = (l.mask?.defaultColor ?? 255) / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = x0 + x; const gy = y0 + y;
    const si = ((gy - top) * img.width + (gx - left)) * 4; const di = (y * w + x) * 4;
    let a = img.data[si + 3] / 255; let f = op;
    if (m) {
      const mx = gx - (m.left ?? 0); const my = gy - (m.top ?? 0);
      f *= mx >= 0 && my >= 0 && mx < m.imageData!.width && my < m.imageData!.height ? m.imageData!.data[(my * m.imageData!.width + mx) * 4] / 255 : mDef;
    }
    if (clipTo) f *= gx >= clipTo.x0 && gx < clipTo.x1 && gy >= clipTo.y0 && gy < clipTo.y1 ? clipTo.alpha[(gy - clipTo.y0) * (clipTo.x1 - clipTo.x0) + (gx - clipTo.x0)] / 255 : 0;
    out[di] = img.data[si]; out[di + 1] = img.data[si + 1]; out[di + 2] = img.data[si + 2]; if (k) { k[y * w + x] = f; out[di + 3] = Math.round(a * 255); } else out[di + 3] = Math.round(a * f * 255);
  }
  return { x: x0, y: y0, w, h, data: out, k };
}

/** Flattens a layer tree onto a transparent canvas. Supports visibility, opacity, common blend modes, masks, clipping and groups. Layer effects and adjustment layers are not applied. */
async function compose(layers: Layer[], W: number, H: number, count = { n: 0 }): Promise<Buffer> {
  let acc: Buffer = Buffer.alloc(W * H * 4);
  let clipBase: { x0: number; y0: number; x1: number; y1: number; alpha: Uint8Array } | undefined;
  // `k` is the per-pixel strength (opacity x mask x clip). Photoshop blends at full strength and then mixes by k, which differs from what sharp does with a half-transparent layer.
  const put = async (raw: Buffer, w: number, h: number, x: number, y: number, mode: string, k?: Float32Array) => {
    const out = await sharp(acc, { raw: { width: W, height: H, channels: 4 } }).composite([{ input: raw, raw: { width: w, height: h, channels: 4 }, left: x, top: y, blend: mode as any }]).raw().toBuffer();
    if (k) for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const f = k[yy * w + xx]; if (f >= 0.999) continue; const i = ((y + yy) * W + (x + xx)) * 4;
      for (let c = 0; c < 4; c++) out[i + c] = Math.round(acc[i + c] + (out[i + c] - acc[i + c]) * f);
    }
    acc = out;
  };
  for (const l of layers) {
    if (l.hidden) continue;
    if (++count.n > MAX_LAYERS) throw new Error('That Photoshop file has too many layers to flatten. Turn on Maximize Compatibility or export it as a PNG or JPG.');
    const mode = BLEND[(l.blendMode ?? 'normal').toLowerCase()] ?? 'over';
    if (l.children) {
      const pass = (l.blendMode ?? '').toLowerCase() === 'pass through' && (l.opacity ?? 1) >= 0.999 && !l.mask;
      if (pass) { // an ordinary group: its layers blend with everything below
        const inner = await compose(l.children, W, H, count);
        await put(inner, W, H, 0, 0, 'over'); // children already carry their own blending against a clear canvas
      } else {
        const inner = await compose(l.children, W, H, count);
        const p = prepare({ imageData: { width: W, height: H, data: inner }, left: 0, top: 0, opacity: l.opacity, mask: l.mask }, W, H, mode !== 'over');
        if (p) await put(p.data, p.w, p.h, p.x, p.y, mode, p.k);
      }
      clipBase = undefined; continue;
    }
    const p = prepare(l, W, H, mode !== 'over', l.clipping ? clipBase : undefined);
    if (!p) continue;
    await put(p.data, p.w, p.h, p.x, p.y, mode, p.k);
    if (!l.clipping) { // remember this layer's shape for any layers clipped to it
      const a = new Uint8Array(p.w * p.h); for (let i = 0; i < a.length; i++) a[i] = Math.round(p.data[i * 4 + 3] * (p.k ? p.k[i] : 1));
      clipBase = { x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h, alpha: a };
    }
  }
  return acc;
}

const NO_PREVIEW = 'That Photoshop file has no flattened preview and its layers could not be combined. In Photoshop, turn on Maximize Compatibility when saving, or export it as a PNG or JPG.';
/** True when every pixel of an RGBA buffer is identical, which is what a placeholder preview looks like. */
const uniform = (d: ArrayLike<number>) => { for (let i = 4; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2] || d[i + 3] !== d[3]) return false; return true; };
const blank = (d: ArrayLike<number>) => { for (let i = 0; i < d.length; i++) if (d[i] !== 0) return false; return true; };

/** Combines only the layers (ignoring any stored preview). Exported so the layer compositor can be checked against Photoshop's own preview. */
export async function layersToPng(file: string): Promise<Buffer> {
  const full = readPsd(await fsp.readFile(file), { skipThumbnail: true, useImageData: true });
  if (!full.children?.length) throw new Error(NO_PREVIEW);
  const raw = await compose(full.children as Layer[], full.width, full.height);
  return sharp(Buffer.from(raw.buffer, raw.byteOffset, full.width * full.height * 4), { raw: { width: full.width, height: full.height, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
}

/** Flattens a Photoshop file to PNG. Uses the preview Photoshop stores when there is one, otherwise combines the layers. */
export async function psdToPng(file: string): Promise<Buffer> {
  const buf = await fsp.readFile(file);
  if (buf.subarray(0, 4).toString('latin1') !== '8BPS') throw new Error('That is not a Photoshop file.');
  if (buf.readUInt16BE(4) !== 1) throw new Error('Large-format Photoshop files (.psb) are not supported. Export it as a PNG or JPG.');
  const w = buf.readUInt32BE(18); const h = buf.readUInt32BE(14);
  if (!w || !h || w * h > MAX_PIXELS) throw new Error('That Photoshop file is too large. Export it at a smaller size, or as a PNG or JPG.');
  const read = (skipLayers: boolean) => {
    try { return readPsd(buf, { skipLayerImageData: skipLayers, skipThumbnail: true, useImageData: true }); }
    catch (e: any) { throw new Error(`That Photoshop file could not be read (${String(e?.message ?? e).slice(0, 80)}). Save it as a PNG or JPG instead.`); }
  };
  const first = read(true);
  const d = first.imageData;
  const stored = d && d.data.length >= d.width * d.height * 4 ? to8(d.data) : null;
  const toPng = (raw: Uint8Array | Uint8ClampedArray | Buffer, width: number, height: number) =>
    sharp(Buffer.from(raw.buffer, raw.byteOffset, width * height * 4), { raw: { width, height, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
  // A real preview has detail. A blank or single-colour one is the placeholder Photoshop leaves without Maximize Compatibility.
  if (stored && !uniform(stored)) return toPng(stored, d!.width, d!.height);
  const full = first.children?.length ? read(false) : null;
  if (full?.children?.length) {
    const raw = await compose(full.children as Layer[], full.width, full.height);
    if (!blank(raw)) return toPng(raw, full.width, full.height);
  }
  if (stored && !blank(stored)) return toPng(stored, d!.width, d!.height); // genuinely one flat colour
  throw new Error(NO_PREVIEW);
}
