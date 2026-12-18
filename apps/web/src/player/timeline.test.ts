import { describe, expect, it } from 'vitest';
import { neededHashes, playingAt, segmentAt, upcoming, type Entry, type Segment } from './timeline';

const e = (id: string, durationSec: number, rendition: string | null = `sha256:${id.repeat(64).slice(0, 64)}`): Entry => ({ slideId: id, title: id, kind: 'image', rendition, durationSec, fit: 'cover' });
const T0 = Date.parse('2026-12-20T15:00:00Z');
const seg = (from: number, to: number, seq: Entry[]): Segment => ({ from: new Date(from).toISOString(), to: new Date(to).toISOString(), level: 'screenDefault', sequence: seq });

describe('timeline engine', () => {
  const segs = [seg(T0, T0 + 3600_000, [e('a', 10), e('b', 5)])];

  it('finds nothing outside every segment', () => {
    expect(segmentAt(T0 - 1, segs)).toBeNull();
    expect(playingAt(T0 + 3600_000, segs)).toBeNull();
  });
  it('loops the sequence from the segment start', () => {
    expect(playingAt(T0, segs)).toMatchObject({ index: 0, offsetSec: 0 });
    const p = playingAt(T0 + 12_000, segs)!;
    expect(p.entry.slideId).toBe('b'); expect(p.offsetSec).toBeCloseTo(2); expect(p.remainingSec).toBeCloseTo(3);
    const again = playingAt(T0 + 15_000 + 1_000, segs)!;
    expect(again.entry.slideId).toBe('a'); expect(again.offsetSec).toBeCloseTo(1);
  });
  it('changes the showing key on each pass of the same slide', () => {
    expect(playingAt(T0 + 1_000, segs)!.showing).not.toBe(playingAt(T0 + 16_000, segs)!.showing);
    expect(playingAt(T0 + 1_000, segs)!.showing).toBe(playingAt(T0 + 2_000, segs)!.showing);
  });
  it('clamps tiny durations and ignores empty segments', () => {
    expect(playingAt(T0, [seg(T0, T0 + 1000, [e('a', 0)])])!.remainingSec).toBeCloseTo(0.1);
    expect(playingAt(T0, [seg(T0, T0 + 1000, [])])).toBeNull();
  });
  it('knows what comes next, even across a segment boundary for a single slide', () => {
    expect(upcoming(playingAt(T0, segs)!, segs)!.slideId).toBe('b');
    const two = [seg(T0, T0 + 10_000, [e('a', 10)]), seg(T0 + 10_000, T0 + 20_000, [e('z', 10)])];
    expect(upcoming(playingAt(T0, two)!, two)!.slideId).toBe('z');
  });
  it('lists the hashes needed inside the horizon, soonest first', () => {
    const later = seg(T0 + 7200_000, T0 + 7300_000, [e('c', 5)]);
    expect(neededHashes(T0, 3600_000, [...segs, later])).toHaveLength(2);
    expect(neededHashes(T0, 3 * 3600_000, [...segs, later])).toHaveLength(3);
  });
});
