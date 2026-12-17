import { DateTime } from 'luxon';
import { hmToMinutes, isInWindow, windowBoundaries } from './window';
import type {
  CompileInput, CompiledTimeline, CompilerPlaylist, CompilerSlide, SourceLevel, TimelineEntry, TimelineSegment,
} from './types';

const DAY = 86_400_000;

interface Interval { from: number; to: number; scheduleId: string; blockId: string; blockName?: string; playlistId: string; priority: number; streamAssetId?: string | null }

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Local wall time on a given local day → UTC ms (DST aware). `24:00` = next midnight. */
function localMs(day: DateTime, hm: string): number {
  const mins = hmToMinutes(hm);
  return day.startOf('day').plus({ minutes: 0 }).set({ hour: 0, minute: 0 }).plus({ days: Math.floor(mins / 1440) }).set({ hour: Math.floor((mins % 1440) / 60), minute: mins % 60 }).toMillis();
}

function weeklyIntervals(blocks: { id: string; daysOfWeek: number[]; start: string; end: string; playlistId: string; streamAssetId?: string | null }[], scheduleId: string, priority: number, name: string | undefined, fromMs: number, toMs: number, tz: string): Interval[] {
  const out: Interval[] = [];
  let day = DateTime.fromMillis(fromMs, { zone: tz }).startOf('day').minus({ days: 1 });
  const last = DateTime.fromMillis(toMs, { zone: tz }).startOf('day').plus({ days: 1 });
  while (day <= last) {
    const dow = day.weekday % 7;
    for (const b of blocks) {
      if (!b.daysOfWeek.includes(dow)) continue;
      const s = localMs(day, b.start);
      let e = localMs(day, b.end);
      if (e <= s) e = localMs(day.plus({ days: 1 }), b.end); // overnight
      const from = Math.max(s, fromMs);
      const to = Math.min(e, toMs);
      if (to > from) out.push({ from, to, scheduleId, blockId: b.id, blockName: name, playlistId: b.playlistId, priority, streamAssetId: b.streamAssetId });
    }
    day = day.plus({ days: 1 }).startOf('day');
  }
  return out;
}

/** The slides a playlist would play at instant `ms` (published + inside window), in play order. */
export function playlistSlidesAt(playlist: CompilerPlaylist, slides: CompilerSlide[], ms: number, tz: string, seedExtra = ''): CompilerSlide[] {
  const active = slides.filter((s) => s.status === 'published' && isInWindow(s.window, ms, tz));
  const byId = new Map(active.map((s) => [s.id, s]));
  const picked: CompilerSlide[] = [];
  const seen = new Set<string>();
  const push = (s: CompilerSlide) => { if (!seen.has(s.id)) { seen.add(s.id); picked.push(s); } };
  for (const item of playlist.items) {
    if (item.kind === 'slide') { const s = byId.get(item.slideId); if (s) push(s); }
    else {
      active.filter((s) => s.tags.includes(item.tag)).sort((a, b) => a.title.localeCompare(b.title)).forEach(push);
    }
  }
  if (playlist.order === 'shuffle' && picked.length > 1) {
    const rnd = mulberry32(hashStr(playlist.id + seedExtra));
    for (let i = picked.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [picked[i], picked[j]] = [picked[j], picked[i]]; }
  }
  return picked;
}

const toEntry = (s: CompilerSlide): TimelineEntry => ({
  slideId: s.id, title: s.title, kind: s.kind, rendition: s.rendition, durationSec: s.durationSec, fit: s.fit, ...(s.streamUrl ? { streamUrl: s.streamUrl } : {}),
});

/**
 * Compile everything that decides what a screen plays into flat segments.
 * Precedence: screen one-time → group one-time → screen weekly → group weekly → screen default → org default.
 * A level whose playlist has nothing playable at that moment (everything outside its window) falls through to the next.
 */
export function compileTimeline(input: CompileInput): CompiledTimeline {
  const tz = input.timezone;
  const fromMs = input.from.getTime();
  const toMs = fromMs + (input.horizonDays ?? 14) * DAY;
  const playlists = new Map(input.playlists.map((p) => [p.id, p]));
  const streams = new Map((input.streams ?? []).map((s) => [s.id, s]));

  const levels: Record<'screenOneTime' | 'groupOneTime' | 'screenWeekly' | 'groupWeekly', Interval[]> = { screenOneTime: [], groupOneTime: [], screenWeekly: [], groupWeekly: [] };
  for (const sch of input.schedules ?? []) {
    const isScreen = sch.targetType === 'screen' && sch.targetId === input.screenId;
    const isGroup = sch.targetType === 'group' && input.groupIds.includes(sch.targetId);
    if (!isScreen && !isGroup) continue;
    if (sch.kind === 'oneTime') {
      const key = isScreen ? 'screenOneTime' : 'groupOneTime';
      for (const b of sch.oneTimeBlocks) {
        const s = Math.max(Date.parse(b.startsAt), fromMs);
        const e = Math.min(Date.parse(b.endsAt), toMs);
        if (e > s) levels[key].push({ from: s, to: e, scheduleId: sch.id, blockId: b.id, blockName: b.name ?? sch.name, playlistId: b.playlistId, priority: sch.priority, streamAssetId: b.streamAssetId });
      }
    } else {
      const key = isScreen ? 'screenWeekly' : 'groupWeekly';
      levels[key].push(...weeklyIntervals(sch.weeklyBlocks, sch.id, sch.priority, sch.name, fromMs, toMs, tz));
    }
  }

  // Boundaries: every place the answer can change.
  const bounds = new Set<number>([fromMs, toMs]);
  for (const list of Object.values(levels)) for (const iv of list) { bounds.add(iv.from); bounds.add(iv.to); }
  const interesting = new Set<string>();
  const collectPlaylist = (id?: string | null) => { if (id) interesting.add(id); };
  Object.values(levels).forEach((l) => l.forEach((iv) => collectPlaylist(iv.playlistId)));
  collectPlaylist(input.screenDefaultPlaylistId); collectPlaylist(input.orgDefaultPlaylistId);
  const needed = new Set<string>();
  for (const id of interesting) {
    const p = playlists.get(id); if (!p) continue;
    for (const it of p.items) if (it.kind === 'slide') needed.add(it.slideId);
    if (p.items.some((i) => i.kind === 'tag')) input.slides.forEach((s) => { if (p.items.some((i) => i.kind === 'tag' && s.tags.includes(i.tag))) needed.add(s.id); });
  }
  for (const s of input.slides) if (s.status === 'published' && needed.has(s.id)) windowBoundaries(s.window, fromMs, toMs, tz).forEach((t) => bounds.add(t));

  const sorted = [...bounds].filter((t) => t >= fromMs && t <= toMs).sort((a, b) => a - b);
  const pick = (list: Interval[], t: number): Interval[] => list.filter((iv) => iv.from <= t && t < iv.to).sort((a, b) => b.priority - a.priority || b.from - a.from);

  const raw: (TimelineSegment & { _key: string })[] = [];
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b <= a) continue;
    const candidates: { level: SourceLevel; iv?: Interval; playlistId: string | null }[] = [];
    for (const lv of ['screenOneTime', 'groupOneTime', 'screenWeekly', 'groupWeekly'] as const) for (const iv of pick(levels[lv], a)) candidates.push({ level: lv, iv, playlistId: iv.playlistId });
    if (input.screenDefaultPlaylistId) candidates.push({ level: 'screenDefault', playlistId: input.screenDefaultPlaylistId });
    if (input.orgDefaultPlaylistId) candidates.push({ level: 'orgDefault', playlistId: input.orgDefaultPlaylistId });

    let chosen: TimelineSegment | null = null;
    for (const c of candidates) {
      const pl = c.playlistId ? playlists.get(c.playlistId) : undefined;
      if (!pl) continue;
      const day = DateTime.fromMillis(a, { zone: tz }).toISODate() ?? '';
      const slides = playlistSlidesAt(pl, input.slides, a, tz, day);
      const stream = c.iv?.streamAssetId ? streams.get(c.iv.streamAssetId) : undefined;
      if (slides.length === 0 && !stream) continue;
      const sequence = slides.map(toEntry);
      chosen = {
        from: new Date(a).toISOString(), to: new Date(b).toISOString(), level: c.level,
        scheduleId: c.iv?.scheduleId, blockId: c.iv?.blockId, blockName: c.iv?.blockName,
        playlistId: pl.id, playlistName: pl.name,
        streamTakeover: stream ? { assetId: stream.id, url: stream.url } : null,
        sequence, loopSec: sequence.reduce((n, e) => n + e.durationSec, 0),
      };
      break;
    }
    if (!chosen) chosen = { from: new Date(a).toISOString(), to: new Date(b).toISOString(), level: 'none', playlistId: null, streamTakeover: null, sequence: [], loopSec: 0 };
    const key = [chosen.level, chosen.scheduleId, chosen.blockId, chosen.playlistId, chosen.streamTakeover?.assetId, chosen.sequence.map((e) => e.slideId).join('|')].join('~');
    raw.push({ ...chosen, _key: key });
  }

  // Merge neighbours with identical content so clients don't restart a loop on a no-op boundary.
  const segments: TimelineSegment[] = [];
  let prevKey = '';
  for (const r of raw) {
    const { _key, ...seg } = r;
    const last = segments[segments.length - 1];
    if (last && prevKey === _key && last.to === seg.from) last.to = seg.to;
    else segments.push(seg);
    prevKey = _key;
  }
  return { generatedAt: new Date().toISOString(), from: new Date(fromMs).toISOString(), to: new Date(toMs).toISOString(), timezone: tz, segments };
}

/** Which segment is playing at `at`? */
export function segmentAt(tl: CompiledTimeline, at: Date | number): TimelineSegment | undefined {
  const t = typeof at === 'number' ? at : at.getTime();
  return tl.segments.find((s) => Date.parse(s.from) <= t && t < Date.parse(s.to));
}

/** Which entry is on screen at `at`? Loops are anchored to the segment start, so every client agrees. */
export function entryAt(seg: TimelineSegment, at: Date | number): { entry: TimelineEntry; offsetSec: number } | undefined {
  if (!seg.sequence.length || seg.loopSec <= 0) return undefined;
  const t = typeof at === 'number' ? at : at.getTime();
  let pos = ((t - Date.parse(seg.from)) / 1000) % seg.loopSec;
  for (const e of seg.sequence) {
    if (pos < e.durationSec) return { entry: e, offsetSec: pos };
    pos -= e.durationSec;
  }
  return undefined;
}
