import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import satori from 'satori';
import { DateTime } from 'luxon';
import type { BoardConfig, CalEvent } from '@churchscreens/shared';

/**
 * Draws the "this week at church" slide as a 1920x1080 image. Satori lays the slide out as flexbox and turns it into an SVG
 * with the text already converted to shapes, using fonts bundled with the server, so the result is identical on every machine.
 * sharp then rasterizes that SVG.
 */
export const W = 1920; export const H = 1080; const M = 110;
/** Bump when the drawing changes, so existing slides redraw. */
const RENDER_VERSION = 2;

type Font = 'sans' | 'serif';
const FONT_PKG = { sans: ['inter', 'Inter'], serif: ['source-serif-4', 'Serif'] } as const;
type SatoriFont = { name: string; data: Buffer; weight: 400 | 600 | 700 | 800; style: 'normal' };
let fontsP: Promise<SatoriFont[]> | null = null;
/** Latin and Latin Extended (accents) in four weights of each family. */
export function loadFonts(): Promise<SatoriFont[]> {
  fontsP ??= (async () => {
    const req = createRequire(import.meta.url); const out: SatoriFont[] = [];
    for (const [pkg, name] of Object.values(FONT_PKG)) {
      const dir = `${req.resolve(`@fontsource/${pkg}/package.json`).replace(/package\.json$/, '')}files/`;
      for (const weight of [400, 600, 700, 800] as const) for (const set of ['latin', 'latin-ext']) out.push({ name, data: await fsp.readFile(`${dir}${pkg}-${set}-${weight}-normal.woff`), weight, style: 'normal' });
    }
    return out;
  })().catch((e) => { fontsP = null; throw e; });
  return fontsP;
}

const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); const f = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255); };
export const onColor = (hex: string) => (lum(hex) > 0.45 ? '#14201b' : '#ffffff');
export const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };

// ---- choosing what to show ----
export interface Shown { ev: CalEvent; extra: number }
export interface Selection { shown: Shown[]; total: number; overflow: number; from: DateTime; to: DateTime }

const endOf = (e: CalEvent, tz: string) => (e.endsAt ? Date.parse(e.endsAt) : e.allDay ? DateTime.fromISO(e.startsAt, { zone: tz }).endOf('day').toMillis() : Date.parse(e.startsAt) + 3600_000);

export function selectEvents(events: CalEvent[], cfg: BoardConfig, nowMs: number, tz: string): Selection {
  const now = DateTime.fromMillis(nowMs, { zone: tz });
  let from = now; let to: DateTime;
  if (cfg.range.mode === 'week') { const back = (now.weekday % 7 - cfg.range.weekStart + 7) % 7; to = now.startOf('day').minus({ days: back }).plus({ days: 7 }); }
  else to = now.startOf('day').plus({ days: cfg.range.days });
  if (to <= from) to = from.plus({ days: 1 });
  const inRange = events.filter((e) => Date.parse(e.startsAt) < to.toMillis() && endOf(e, tz) > from.toMillis()).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  let rows: Shown[];
  if (cfg.collapseRepeats) { const by = new Map<string, Shown>(); for (const ev of inRange) { const k = ev.eventId || ev.id; const h = by.get(k); if (h) h.extra++; else by.set(k, { ev, extra: 0 }); } rows = [...by.values()]; }
  else rows = inRange.map((ev) => ({ ev, extra: 0 }));
  return { shown: rows.slice(0, cfg.maxEvents), total: rows.length, overflow: Math.max(0, rows.length - cfg.maxEvents), from, to };
}

export function boardHash(cfg: BoardConfig, sel: Selection, nowMs: number, tz: string, bgKey: string | null): string {
  const today = DateTime.fromMillis(nowMs, { zone: tz }).toISODate();
  return crypto.createHash('sha1').update(JSON.stringify({ v: RENDER_VERSION, cfg, bgKey, today, o: sel.overflow, t: sel.total, rows: sel.shown.map((s) => [s.ev.id, s.ev.name, s.ev.startsAt, s.ev.endsAt, s.ev.location, s.ev.summary, s.extra, s.ev.recurrence, s.ev.allDay]) })).digest('hex');
}

// ---- formatting ----
function timeText(e: CalEvent, cfg: BoardConfig, tz: string): string {
  if (e.allDay) return 'All day';
  const s = DateTime.fromISO(e.startsAt, { zone: tz }); const en = e.endsAt ? DateTime.fromISO(e.endsAt, { zone: tz }) : null;
  const f = (d: DateTime) => (cfg.timeFormat === '24h' ? d.toFormat('HH:mm') : d.toFormat('h:mm a'));
  if (!cfg.show.endTime || !en || !en.hasSame(s, 'day') || en <= s) return f(s);
  if (cfg.timeFormat === '12h' && s.toFormat('a') === en.toFormat('a')) return `${s.toFormat('h:mm')} – ${f(en)}`;
  return `${f(s)} – ${f(en)}`;
}
const dayLabel = (d: DateTime, now: DateTime) => (d.hasSame(now, 'day') ? 'Today' : d.hasSame(now.plus({ days: 1 }), 'day') ? 'Tomorrow' : null);

function metaText(s: Shown, cfg: BoardConfig, tz: string, withDay: boolean): string {
  const d = DateTime.fromISO(s.ev.startsAt, { zone: tz }); const parts: string[] = [];
  if (withDay) parts.push(d.toFormat('ccc, LLL d'));
  if (cfg.show.time) parts.push(timeText(s.ev, cfg, tz));
  if (cfg.show.location && s.ev.location) parts.push(s.ev.location);
  if (s.extra > 0 || (cfg.collapseRepeats && s.ev.recurrence && s.extra > 0)) parts.push(s.ev.recurrence ?? `${s.extra} more ${s.extra === 1 ? 'time' : 'times'}`);
  return parts.join('  ·  ');
}

// ---- drawing ----
type Style = Record<string, string | number>;
export interface Node { type: string; props: { style: Style; children?: Node | string | (Node | string | null)[]; src?: string; width?: number; height?: number } }
export const el = (style: Style, children?: Node['props']['children']): Node => ({ type: 'div', props: { style: { display: 'flex', ...style }, children } });
const SIZE = { small: 0.85, medium: 1, large: 1.15 } as const;
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
void DOW;

export async function renderBoard(cfg: BoardConfig, sel: Selection, opts: { tz: string; nowMs: number; bg?: Buffer | null }): Promise<Buffer> {
  const { tz } = opts; const now = DateTime.fromMillis(opts.nowMs, { zone: tz }); const st = cfg.style; const sc = SIZE[st.size];
  const center = st.align === 'center'; const fam = FONT_PKG[st.font][1];
  const ink = (a = 1) => rgba(st.text, a);
  /** One line of text that ends in an ellipsis instead of spilling. */
  const line = (str: string, o: { size: number; weight?: number; color?: string; caps?: boolean; spacing?: number; lines?: number; style?: Style }): Node => el({
    fontSize: o.size, fontWeight: o.weight ?? 500, color: o.color ?? st.text, lineHeight: 1.18, ...(o.caps ? { textTransform: 'uppercase' } : {}), ...(o.spacing ? { letterSpacing: o.spacing } : {}),
    maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', ...(o.lines && o.lines > 1 ? { lineClamp: o.lines } : { whiteSpace: 'nowrap' }), ...(o.style ?? {}),
  }, str);

  // header
  const head: Node[] = [];
  if (cfg.kicker.trim()) head.push(line(cfg.kicker, { size: 30 * sc, weight: 700, color: st.accent, caps: true, spacing: 3, style: { marginBottom: 14 } }));
  if (cfg.title.trim()) head.push(line(cfg.title, { size: 96 * sc, weight: 800, style: { lineHeight: 1.08 } }));
  if (cfg.showDates) {
    const last = sel.to.minus({ days: 1 });
    head.push(line(sel.from.hasSame(last, 'day') ? sel.from.toFormat('cccc, LLLL d') : `${sel.from.toFormat('LLL d')} to ${last.toFormat('LLL d')}`, { size: 34 * sc, color: ink(0.7), style: { marginTop: 10 } }));
  }
  const headH = (cfg.kicker.trim() ? 30 * sc * 1.18 + 14 : 0) + (cfg.title.trim() ? 96 * sc * 1.08 : 0) + (cfg.showDates ? 34 * sc * 1.18 + 10 : 0);
  const footer = sel.overflow > 0 && cfg.show.moreCount ? 56 : 0;
  const areaH = H - 2 * M + 20 - headH - 40 - footer - (headH ? 0 : 0);
  const n = sel.shown.length;
  const body: Node[] = [];

  if (!n) {
    body.push(el({ flex: 1, width: '100%', alignItems: 'center', justifyContent: center ? 'center' : 'flex-start', textAlign: center ? 'center' : 'left' }, line(cfg.empty.message || 'Nothing on the calendar.', { size: 64 * sc, weight: 600, color: ink(0.9), lines: 3 })));
  } else if (cfg.layout === 'list') {
    const gap = 18; const rowH = Math.min(176, (areaH - gap * (n - 1)) / n); const pad = 12; const withSummary = cfg.show.summary && rowH >= 126;
    const ts = Math.max(30, Math.min(58, rowH * 0.34)) * sc; const ms = Math.max(22, Math.min(36, rowH * 0.22)) * sc;
    body.push(el({ flexDirection: 'column', gap, width: '100%' }, sel.shown.map((s) => {
      const d = DateTime.fromISO(s.ev.startsAt, { zone: tz }); const b = rowH - pad * 2; const meta = metaText(s, cfg, tz, !cfg.show.dateBadge);
      const padL = cfg.show.dateBadge ? pad : 28; // satori sizes boxes without their padding, so take it off the width here
      return el({ height: rowH, width: W - 2 * M - padL - 28, alignItems: 'center', background: rgba(st.text, st.cardOpacity / 100), borderRadius: 22, paddingLeft: padL, paddingRight: 28, gap: 30 }, [
        cfg.show.dateBadge ? el({ width: b, height: b, flexShrink: 0, borderRadius: 16, background: st.accent, flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: onColor(st.accent) }, [
          el({ fontSize: b * 0.19, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1.5, lineHeight: 1.1 }, d.hasSame(now, 'day') ? 'Today' : d.toFormat('ccc')),
          el({ fontSize: b * 0.46, fontWeight: 800, lineHeight: 1.05 }, d.toFormat('d')),
        ]) : null,
        el({ flexDirection: 'column', flex: 1, minWidth: 0, gap: 6 }, [
          line(s.ev.name, { size: ts, weight: 700 }),
          meta ? line(meta, { size: ms, color: ink(0.75) }) : null,
          withSummary && s.ev.summary ? line(s.ev.summary, { size: ms * 0.92, weight: 400, color: ink(0.6) }) : null,
        ]),
      ]);
    })));
  } else if (cfg.layout === 'by-day') {
    const groups: { day: DateTime; items: Shown[] }[] = [];
    for (const s of sel.shown) { const d = DateTime.fromISO(s.ev.startsAt, { zone: tz }).startOf('day'); const g = groups.at(-1); if (g && g.day.equals(d)) g.items.push(s); else groups.push({ day: d, items: [s] }); }
    const natural = groups.length * (44 + 8 + 14 + 26) + n * 66; const k = Math.min(1, Math.max(0.55, areaH / natural)) * sc;
    const timeW = cfg.show.time ? Math.max(...sel.shown.map((q) => timeText(q.ev, cfg, tz).length)) * 38 * k * 0.58 + 44 * k : 0;
    body.push(el({ flexDirection: 'column', gap: 26 * k, width: '100%' }, groups.map((g) => {
      const rel = dayLabel(g.day, now);
      return el({ flexDirection: 'column', width: '100%' }, [
        line(`${rel ? `${rel}  ·  ` : ''}${g.day.toFormat('cccc, LLL d')}`, { size: 34 * k, weight: 700, color: st.accent, caps: true, spacing: 2.5 }),
        el({ height: 2, width: '100%', background: ink(0.18), marginTop: 8, marginBottom: 14 }),
        ...g.items.map((s) => el({ height: 66 * k, width: '100%', alignItems: 'center' }, [
          cfg.show.time ? el({ width: timeW, flexShrink: 0 }, line(timeText(s.ev, cfg, tz), { size: 38 * k, weight: 600, color: ink(0.85) })) : null,
          el({ flex: 1, minWidth: 0 }, line(`${s.ev.name}${s.extra > 0 ? ` · ${s.ev.recurrence ?? `${s.extra} more`}` : ''}`, { size: 44 * k, weight: 700 })),
          cfg.show.location && s.ev.location ? el({ maxWidth: '36%', marginLeft: 40, flexShrink: 0 }, line(s.ev.location, { size: 32 * k, color: ink(0.65) })) : null,
        ])),
      ]);
    })));
  } else {
    const cols = n <= 2 ? n : n <= 4 ? 2 : n <= 9 ? 3 : 5; const rows = Math.ceil(n / cols); const gap = 26;
    const cw = Math.floor((W - 2 * M - gap * (cols - 1)) / cols) - 2; const ch = Math.min(440, (areaH - gap * (rows - 1)) / rows); const pad = Math.min(36, cw * 0.1);
    const lines = Math.max(1, Math.min(3, Math.floor((ch - pad * 2 - 120) / (50 * sc * 1.18))));
    body.push(el({ flexWrap: 'wrap', alignContent: 'flex-start', width: '100%', gap, justifyContent: center ? 'center' : 'flex-start' }, sel.shown.map((s) => {
      const d = DateTime.fromISO(s.ev.startsAt, { zone: tz }); const rel = dayLabel(d, now);
      const meta = [cfg.show.time ? timeText(s.ev, cfg, tz) : '', cfg.show.location ? s.ev.location : '', s.extra > 0 ? s.ev.recurrence ?? `${s.extra} more ${s.extra === 1 ? 'time' : 'times'}` : ''].filter(Boolean).join('  ·  ');
      return el({ width: cw - pad * 2, height: ch - pad * 2, flexDirection: 'column', padding: pad, background: rgba(st.text, st.cardOpacity / 100), borderRadius: 24 }, [
        el({ width: 64, height: 7, borderRadius: 4, background: st.accent, marginBottom: 15 }),
        line(`${rel ? `${rel} · ` : ''}${d.toFormat('ccc, LLL d')}`, { size: 28 * sc, weight: 700, color: st.accent, caps: true, spacing: 2 }),
        el({ flex: 1, marginTop: 14, minHeight: 0 }, line(s.ev.name, { size: 50 * sc, weight: 800, lines, style: { lineHeight: 1.12 } })),
        meta ? line(meta, { size: 28 * sc, color: ink(0.75), lines: 2 }) : null,
      ]);
    })));
  }
  if (footer) body.push(el({ marginTop: 'auto', width: '100%', justifyContent: center ? 'center' : 'flex-start' }, line(`and ${sel.overflow} more`, { size: 30 * sc, weight: 600, color: ink(0.75) })));

  // background
  let bgNode: Node | null = null;
  if (opts.bg) {
    const jpg = await sharp(opts.bg).resize(W, H, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer();
    bgNode = { type: 'img', props: { src: `data:image/jpeg;base64,${jpg.toString('base64')}`, width: W, height: H, style: { position: 'absolute', left: 0, top: 0, width: W, height: H } } };
  }
  const bg = bgNode ? st.bg : st.bg2 ? `linear-gradient(135deg, ${st.bg}, ${st.bg2})` : st.bg;
  const root = el({ width: W, height: H, position: 'relative', flexDirection: 'column', background: bg, fontFamily: fam, color: st.text }, [
    bgNode,
    bgNode ? el({ position: 'absolute', left: 0, top: 0, width: W, height: H, background: rgba(st.bg, st.overlay / 100) }) : null,
    el({ flexDirection: 'column', width: W - 2 * M, height: H - 2 * M + 20, marginLeft: M, marginTop: M, ...(center ? { alignItems: 'center', textAlign: 'center' } : {}) }, [
      el({ flexDirection: 'column', ...(center ? { alignItems: 'center' } : {}), maxWidth: '100%', marginBottom: 40 }, head),
      el({ flexDirection: 'column', flex: 1, width: '100%', minHeight: 0 }, body),
    ]),
  ]);
  const svg = await satori(root as any, { width: W, height: H, fonts: await loadFonts() });
  return sharp(Buffer.from(svg)).png().toBuffer();
}
