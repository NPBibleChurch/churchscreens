import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Banner, Button, Card, SegmentedControl, Switch, TextField } from '../ds';
import { Crumbs, ErrorNote, PageHeader, Spinner, useToast } from '../ui';
import { oapi, errMsg, tusUpload } from '../lib/api';
import { useOrgQuery } from '../lib/session';

/** Settings of a designed slide. Saved on the asset so the slide can be reopened later. */
export type Design = {
  bg: string; bg2: string | null; kicker: string; headline: string; body: string; color: string;
  align: 'left' | 'center' | 'right'; valign: 'top' | 'middle' | 'bottom'; font: 'sans' | 'serif'; headSize: number; bodySize: number;
  /** A QR code in one corner, such as a sign-up or giving link. */
  qr?: Qr | null;
};
export type Qr = { url: string; label: string; corner: 'tl' | 'tr' | 'bl' | 'br'; size: 'small' | 'medium' | 'large' };
const QR_PX = { small: 210, medium: 290, large: 380 } as const;
const DEFAULT_QR: Qr = { url: '', label: 'Scan to sign up', corner: 'br', size: 'medium' };
/** People often type a bare address. Make it one a phone will open. */
export const qrText = (u: string) => { const t = u.trim(); return t && !/^[a-z][a-z0-9+.-]*:/i.test(t) && /^[^\s]+\.[^\s]{2,}/.test(t) ? `https://${t}` : t; };
const qrMatrix = (text: string): { size: number; get: (x: number, y: number) => boolean } | null => {
  try { const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules; return { size: m.size, get: (x, y) => !!m.get(x, y) }; } catch { return null; }
};
const W = 1920; const H = 1080; const MARGIN = 140;
const DEFAULT: Design = { bg: '#123b30', bg2: null, kicker: '', headline: 'Welcome', body: 'We’re glad you’re here.', color: '#ffffff', align: 'center', valign: 'middle', font: 'sans', headSize: 140, bodySize: 60 };
const SWATCHES = ['#123b30', '#1f6f5a', '#101820', '#2b3a67', '#7a2e2e', '#f2a93b', '#faf6ec', '#ffffff', '#000000'];
const SIZES: [string, number, number][] = [['Small', 100, 44], ['Medium', 140, 60], ['Large', 190, 80]];

function fontFamily(d: Design) { return d.font === 'serif' ? 'Georgia, "Times New Roman", serif' : getComputedStyle(document.body).fontFamily || 'system-ui, sans-serif'; }

/** Splits text into lines that fit `max` pixels, honoring manual line breaks. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(t).width > max) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}

export function drawSlide(ctx: CanvasRenderingContext2D, d: Design) {
  ctx.clearRect(0, 0, W, H);
  if (d.bg2) { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, d.bg); g.addColorStop(1, d.bg2); ctx.fillStyle = g; } else ctx.fillStyle = d.bg;
  ctx.fillRect(0, 0, W, H);
  const fam = fontFamily(d);
  const blocks: { lines: string[]; size: number; weight: number; lh: number; gap: number; caps?: boolean; alpha?: number }[] = [];
  const add = (text: string, size: number, weight: number, lh: number, gap: number, extra: object = {}) => {
    if (!text.trim()) return;
    ctx.font = `${weight} ${size}px ${fam}`;
    blocks.push({ lines: wrap(ctx, (extra as any).caps ? text.toUpperCase() : text, W - MARGIN * 2), size, weight, lh, gap, ...extra });
  };
  add(d.kicker, Math.round(d.bodySize * 0.6), 700, 1.3, 28, { caps: true, alpha: 0.8 });
  add(d.headline, d.headSize, 800, 1.1, 40);
  add(d.body, d.bodySize, 500, 1.35, 0, { alpha: 0.92 });
  const q = d.qr && qrText(d.qr.url) ? d.qr : null; const qm = q ? qrMatrix(qrText(q.url)) : null;
  const plate = qm && q ? plateSize(ctx, q) : null;
  const top = MARGIN + (plate && q!.corner[0] === 't' ? plate.h + 40 : 0); const bottom = H - MARGIN - (plate && q!.corner[0] === 'b' ? plate.h + 40 : 0);
  const height = blocks.reduce((n, b, i) => n + b.lines.length * b.size * b.lh + (i < blocks.length - 1 ? b.gap : 0), 0);
  let y = d.valign === 'top' ? top : d.valign === 'bottom' ? bottom - height : (top + bottom - height) / 2;
  const x = d.align === 'left' ? MARGIN : d.align === 'right' ? W - MARGIN : W / 2;
  ctx.textAlign = d.align; ctx.textBaseline = 'top'; ctx.fillStyle = d.color;
  for (const b of blocks) {
    ctx.font = `${b.weight} ${b.size}px ${fam}`; ctx.globalAlpha = b.alpha ?? 1;
    if (b.caps) (ctx as any).letterSpacing = `${Math.round(b.size * 0.12)}px`; else (ctx as any).letterSpacing = '0px';
    for (const line of b.lines) { ctx.fillText(line, x, y + (b.size * b.lh - b.size) / 2); y += b.size * b.lh; }
    y += b.gap; ctx.globalAlpha = 1;
  }
  (ctx as any).letterSpacing = '0px';
  if (qm && q && plate) drawQr(ctx, q, qm, plate);
}

/** The white card behind the code, with room for the caption under it. */
function plateSize(ctx: CanvasRenderingContext2D, q: Qr) {
  const code = QR_PX[q.size]; const pad = Math.round(code * 0.08); const cap = q.label.trim() ? Math.round(code * 0.2) : 0;
  return { code, pad, cap, w: code + pad * 2, h: code + pad * 2 + cap };
}
function drawQr(ctx: CanvasRenderingContext2D, q: Qr, m: { size: number; get: (x: number, y: number) => boolean }, p: { code: number; pad: number; cap: number; w: number; h: number }) {
  const x = q.corner[1] === 'l' ? MARGIN : W - MARGIN - p.w; const y = q.corner[0] === 't' ? MARGIN : H - MARGIN - p.h;
  ctx.fillStyle = '#ffffff'; ctx.beginPath(); (ctx as any).roundRect(x, y, p.w, p.h, 24); ctx.fill();
  const cell = p.code / (m.size + 0);
  ctx.fillStyle = '#000000';
  for (let r = 0; r < m.size; r++) for (let c = 0; c < m.size; c++) if (m.get(c, r)) ctx.fillRect(Math.round(x + p.pad + c * cell), Math.round(y + p.pad + r * cell), Math.ceil(cell), Math.ceil(cell));
  if (p.cap) { ctx.fillStyle = '#111111'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${Math.round(p.code * 0.1)}px system-ui, sans-serif`; ctx.fillText(q.label.trim().slice(0, 40), x + p.w / 2, y + p.pad + p.code + p.cap / 2 + p.pad * 0.2, p.w - p.pad); }
}

export function SlideDesignerPage() {
  const [sp] = useSearchParams();
  const assetId = sp.get('asset');
  const q = useOrgQuery<any>(['asset', assetId], `/assets/${assetId}`, { enabled: !!assetId });
  if (assetId && q.isLoading) return <Spinner />;
  if (assetId && q.isError) return <ErrorNote error={q.error} />;
  return <Designer initial={q.data?.design ? { ...DEFAULT, ...q.data.design } : DEFAULT} fromAsset={q.data} />;
}

function Designer({ initial, fromAsset }: { initial: Design; fromAsset?: any }) {
  const [sp] = useSearchParams();
  const slideId = sp.get('slide');
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast();
  const [d, setD] = React.useState<Design>(initial);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const set = (p: Partial<Design>) => setD((x) => ({ ...x, ...p }));

  const paint = React.useCallback(() => { const c = canvas.current?.getContext('2d'); if (c) drawSlide(c, d); }, [d]);
  React.useEffect(() => { paint(); void document.fonts?.ready.then(paint); }, [paint]);

  const save = async () => {
    setErr('');
    if (!d.headline.trim()) { setErr('Add a headline first.'); return; }
    if (d.qr && !qrText(d.qr.url)) { setErr('Add the link for the QR code, or turn it off.'); return; }
    if (d.qr && !qrMatrix(qrText(d.qr.url))) { setErr('The QR code link is too long. Use a shorter link.'); return; }
    setBusy(true);
    try {
      const blob: Blob = await new Promise((res, rej) => canvas.current!.toBlob((b) => (b ? res(b) : rej(new Error('Could not render the slide.'))), 'image/png'));
      const title = d.headline.trim().split('\n')[0].slice(0, 100);
      const up = await tusUpload(new File([blob], `${title.replace(/[^\w ]+/g, '').trim() || 'slide'}.png`, { type: 'image/png' }), () => {}, ['designed']);
      const id = up.assetId as string;
      await oapi.patch(`/assets/${id}`, { name: title, design: d });
      for (let i = 0; i < 60; i++) { const a = await oapi.get(`/assets/${id}`); if (a.status === 'ready') break; if (a.status === 'failed') throw new Error(a.error ?? 'Processing failed.'); await new Promise((r) => setTimeout(r, 500)); }
      let to: string;
      if (slideId) { await oapi.patch(`/slides/${slideId}`, { assetId: id }); to = `/slides/${slideId}`; }
      else { const s = await oapi.post('/slides', { assetId: id, title, kicker: null, fit: 'cover', durationSec: null, window: {}, tags: [] }); to = `/slides/${s.id}`; }
      toast('Slide saved.'); await qc.invalidateQueries({ queryKey: ['o'] }); nav(to);
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const Swatches = ({ value, onPick, label }: { value: string; onPick: (c: string) => void; label: string }) => (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={label}>
      {SWATCHES.map((c) => <button key={c} type="button" aria-label={c} aria-pressed={value.toLowerCase() === c} onClick={() => onPick(c)} className="h-8 w-8 rounded-full border border-line" style={{ background: c, outline: value.toLowerCase() === c ? '2px solid var(--pine)' : 'none', outlineOffset: 2 }} />)}
      <input type="color" aria-label={`${label} custom`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onPick(e.target.value)} className="h-8 w-10 cursor-pointer rounded-md border border-line bg-transparent p-0" />
    </div>
  );
  const sizeKey = SIZES.find((s) => s[1] === d.headSize)?.[0] ?? 'Medium';

  return (
    <>
      <Crumbs items={[{ label: 'Slides', to: '/slides' }, { label: fromAsset ? 'Edit design' : 'Design a slide' }]} />
      <PageHeader title={fromAsset ? 'Edit design' : 'Design a slide'} sub="Pick a background, add your words and save. You’ll set when it runs next." actions={<Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : slideId ? 'Save design' : 'Save as slide'}</Button>} />
      {err && <Banner tone="offline" title="Couldn’t save">{err}</Banner>}
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-3" style={{ flex: '2 1 480px', position: 'sticky', top: 16 }}>
          <canvas ref={canvas} width={W} height={H} aria-label="Slide preview" className="w-full rounded-lg border border-line" style={{ aspectRatio: '16 / 9', background: d.bg }} />
          <span className="caption text-faint">Preview at 1920 × 1080</span>
        </div>
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 340px' }}>
          <Card title="Words">
            <div className="flex flex-col gap-4">
              <TextField label="Small heading (optional)" placeholder="e.g. This Sunday" value={d.kicker} onChange={(e) => set({ kicker: e.target.value })} />
              <TextField label="Headline" multiline rows={2} value={d.headline} onChange={(e) => set({ headline: e.target.value })} />
              <TextField label="Details (optional)" multiline rows={3} value={d.body} onChange={(e) => set({ body: e.target.value })} />
            </div>
          </Card>
          <Card title="QR code">
            <div className="flex flex-col gap-4">
              <Switch label="Add a QR code" description="Phones can scan it from across the room, for a sign-up or giving link." checked={!!d.qr} onChange={(v) => set({ qr: v ? { ...DEFAULT_QR } : null })} />
              {d.qr && <>
                <TextField label="Link" placeholder="e.g. church.org/picnic" value={d.qr.url} onChange={(e) => set({ qr: { ...d.qr!, url: e.target.value } })} hint={d.qr.url.trim() && !qrMatrix(qrText(d.qr.url)) ? 'That is too long for a QR code. Use a shorter link.' : 'Opens when someone scans it.'} />
                <TextField label="Caption under the code (optional)" maxLength={40} value={d.qr.label} onChange={(e) => set({ qr: { ...d.qr!, label: e.target.value } })} />
                <SegmentedControl label="Corner" options={[{ value: 'tl', label: 'Top left' }, { value: 'tr', label: 'Top right' }, { value: 'bl', label: 'Bottom left' }, { value: 'br', label: 'Bottom right' }]} value={d.qr.corner} onChange={(v) => set({ qr: { ...d.qr!, corner: v as Qr['corner'] } })} />
                <SegmentedControl label="Size" options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} value={d.qr.size} onChange={(v) => set({ qr: { ...d.qr!, size: v as Qr['size'] } })} />
              </>}
            </div>
          </Card>
          <Card title="Look">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2"><span className="body-strong">Background</span><Swatches label="Background" value={d.bg} onPick={(c) => set({ bg: c })} />
                <label className="body flex items-center gap-2"><input type="checkbox" checked={!!d.bg2} onChange={(e) => set({ bg2: e.target.checked ? '#000000' : null })} /> Blend to a second color</label>
                {d.bg2 && <Swatches label="Second color" value={d.bg2} onPick={(c) => set({ bg2: c })} />}</div>
              <div className="flex flex-col gap-2"><span className="body-strong">Text color</span><Swatches label="Text color" value={d.color} onPick={(c) => set({ color: c })} /></div>
              <SegmentedControl label="Size" options={SIZES.map((s) => ({ value: s[0], label: s[0] }))} value={sizeKey} onChange={(v) => { const s = SIZES.find((x) => x[0] === v)!; set({ headSize: s[1], bodySize: s[2] }); }} />
              <SegmentedControl label="Font" options={[{ value: 'sans', label: 'Sans' }, { value: 'serif', label: 'Serif' }]} value={d.font} onChange={(v) => set({ font: v as any })} />
              <SegmentedControl label="Align" options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }]} value={d.align} onChange={(v) => set({ align: v as any })} />
              <SegmentedControl label="Position" options={[{ value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' }]} value={d.valign} onChange={(v) => set({ valign: v as any })} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
