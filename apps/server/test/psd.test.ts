import { describe, it, expect } from 'vitest';
import { writePsd, initializeCanvas } from 'ag-psd';
import sharp from 'sharp';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { psdToPng } from '../src/services/psd.js';

const px = (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
initializeCanvas(((w: number, h: number) => ({ width: w, height: h, getContext: () => ({ createImageData: px, putImageData() {}, getImageData: () => null }) })) as any, px as any);
const solid = (w: number, h: number, r: number, g: number, b: number, a = 255) => { const d = px(w, h); for (let i = 0; i < w * h; i++) d.data.set([r, g, b, a], i * 4); return d as any; };

/** Builds a PSD. With `preview` the file carries a stored flattened image; without it, like Photoshop without Maximize Compatibility, only the layers are there. */
function make(children: any[], w: number, h: number, preview?: [number, number, number]) {
  const doc: any = { width: w, height: h, children };
  if (preview) { doc.imageData = solid(w, h, ...preview); doc.imageData.data[3] = 255; doc.imageData.data[0] = 99; } // one off-colour pixel so it isn't mistaken for a placeholder
  const buf = Buffer.from(writePsd(doc, { generateThumbnail: false }));
  const f = path.join(os.tmpdir(), `t-${Math.random().toString(36).slice(2)}.psd`); fs.writeFileSync(f, buf); return f;
}
const pixel = async (png: Buffer, x: number, y: number) => { const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true }); const i = (y * info.width + x) * info.channels; return [...data.slice(i, i + 4)]; };
const near = (a: number[], b: number[], t = 6) => { const ok = b.every((v, i) => Math.abs(v - a[i]) <= t); if (!ok) console.log('GOT', a, 'WANTED', b); return ok; };

describe('psdToPng', () => {
  const layers = () => [
    { name: 'bg', left: 0, top: 0, imageData: solid(200, 100, 200, 30, 60) },
    { name: 'blue', left: 50, top: 20, opacity: 0.5, blendMode: 'multiply', imageData: solid(80, 40, 40, 80, 220) },
    { name: 'hidden', left: 0, top: 0, hidden: true, imageData: solid(200, 100, 0, 255, 0) },
    { name: 'grp', opened: true, opacity: 0.8, children: [{ name: 'in', left: 10, top: 10, imageData: solid(30, 30, 255, 255, 0, 200) }] },
  ];

  it('uses the stored preview when there is one', async () => {
    const png = await psdToPng(make(layers(), 200, 100, [1, 2, 3]));
    const meta = await sharp(png).metadata(); expect([meta.width, meta.height]).toEqual([200, 100]);
    expect(near(await pixel(png, 5, 90), [1, 2, 3])).toBe(true); // the stored image wins over the layers
    expect((await pixel(png, 0, 0))[0]).toBe(99);
  });

  it('combines the layers when Maximize Compatibility was off', async () => {
    const png = await psdToPng(make(layers(), 200, 100));
    expect(near(await pixel(png, 5, 90), [200, 30, 60, 255])).toBe(true);          // background only
    expect(near(await pixel(png, 60, 30), [115, 20, 56, 255])).toBe(true);        // multiply at 50% opacity
    expect(near(await pixel(png, 15, 15), [234, 171, 22, 255], 8)).toBe(true);    // grouped layer at 80%, over the background; the hidden green layer is ignored
  });

  it('applies layer masks and keeps layers that hang off the canvas', async () => {
    const mask = px(100, 100); for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) mask.data.set(x < 50 ? [255, 255, 255, 255] : [0, 0, 0, 255], (y * 100 + x) * 4);
    const png = await psdToPng(make([
      { name: 'bg', left: 0, top: 0, imageData: solid(200, 100, 10, 10, 10) },
      { name: 'masked', left: 0, top: 0, imageData: solid(100, 100, 250, 250, 250), mask: { left: 0, top: 0, right: 100, bottom: 100, imageData: mask, defaultColor: 0 } },
      { name: 'off', left: 150, top: 50, imageData: solid(100, 100, 0, 0, 255) },
    ], 200, 100));
    expect(near(await pixel(png, 20, 50), [250, 250, 250])).toBe(true);   // inside the mask
    expect(near(await pixel(png, 70, 50), [10, 10, 10])).toBe(true);      // masked away
    expect(near(await pixel(png, 190, 90), [0, 0, 255])).toBe(true);      // layer cropped to the canvas
  });

  it('still opens a file made of one flat colour', async () => {
    const png = await psdToPng(make([{ name: 'flat', left: 0, top: 0, imageData: solid(40, 40, 10, 200, 90) }], 40, 40, [10, 200, 90]));
    expect(near(await pixel(png, 20, 20), [10, 200, 90])).toBe(true);
  });
});
