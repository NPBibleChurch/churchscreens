/** The device manifest, as the browser player sees it, and the timeline engine that says what is on screen now. */

export interface Entry {
  slideId: string; title: string; kind: 'image' | 'video' | 'url' | 'stream'; rendition: string | null;
  durationSec: number; fit: 'cover' | 'contain'; streamUrl?: string | null;
}
export interface Segment {
  from: string; to: string; level: string; blockName?: string | null; playlistId?: string | null; playlistName?: string | null;
  streamTakeover?: { url: string } | null; sequence: Entry[]; loopSec?: number;
}
export interface Asset { sha256: string; bytes: number; mime: string; kind: string; width?: number; height?: number; url: string }
export interface Manifest {
  etag: string; serverTime: string;
  screen: { id: string; name: string; orgName?: string; resolution?: { width: number; height: number }; frameRate?: number; audioEnabled?: boolean; timezone?: string };
  timeline: { segments: Segment[] }; assets: Asset[]; capabilities?: string[];
}

export interface Playing {
  segment: Segment; entry: Entry; index: number;
  /** Seconds into this entry (for videos, where to seek). */
  offsetSec: number; remainingSec: number;
  /** Identifies "the same showing". It changes on each loop iteration of the same slide. */
  showing: string;
}

const dur = (e: Entry) => Math.max(0.1, e.durationSec);
export const hashOf = (rendition: string | null | undefined) => (rendition ? rendition.replace(/^sha256:/, '') : null);

export function segmentAt(nowMs: number, segments: Segment[]): Segment | null {
  return segments.find((s) => Date.parse(s.from) <= nowMs && nowMs < Date.parse(s.to)) ?? null;
}

/** A segment's sequence loops, anchored to the segment start. Same rule as the Mac and Android players. */
export function playingAt(nowMs: number, segments: Segment[]): Playing | null {
  const seg = segmentAt(nowMs, segments);
  if (!seg || !seg.sequence.length) return null;
  const loop = seg.sequence.reduce((n, e) => n + dur(e), 0);
  if (loop <= 0) return null;
  const elapsed = (nowMs - Date.parse(seg.from)) / 1000;
  const iteration = Math.floor(elapsed / loop);
  let pos = elapsed - iteration * loop;
  for (let i = 0; i < seg.sequence.length; i++) {
    const e = seg.sequence[i]; const d = dur(e);
    if (pos < d) return { segment: seg, entry: e, index: i, offsetSec: pos, remainingSec: d - pos, showing: `${seg.from}-${iteration}-${i}-${e.slideId}` };
    pos -= d;
  }
  return null;
}

/** The entry after the current one, so a picture can be ready before it is needed. */
export function upcoming(p: Playing, segments: Segment[]): Entry | null {
  const seq = p.segment.sequence;
  if (seq.length > 1) return seq[(p.index + 1) % seq.length];
  return segmentAt(Date.parse(p.segment.to), segments)?.sequence[0] ?? null;
}

/** Every asset hash needed inside the horizon, soonest first. Used to order downloads. */
export function neededHashes(nowMs: number, horizonMs: number, segments: Segment[]): string[] {
  const seen = new Set<string>();
  for (const s of segments) {
    if (Date.parse(s.to) > nowMs && Date.parse(s.from) < nowMs + horizonMs) for (const e of s.sequence) { const h = hashOf(e.rendition); if (h) seen.add(h); }
  }
  return [...seen];
}
