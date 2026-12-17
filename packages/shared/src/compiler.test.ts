import { describe, it, expect } from 'vitest';
import { compileTimeline, segmentAt, entryAt } from './compiler';
import type { CompilerSlide, CompilerPlaylist, CompilerSchedule } from './types';

const slide = (id: string, over: Partial<CompilerSlide> = {}): CompilerSlide => ({
  id, title: id, status: 'published', tags: [], durationSec: 10, fit: 'cover', kind: 'image', rendition: `sha256:${id}`, assetId: `a-${id}`, window: null, ...over,
});
const pl = (id: string, slideIds: string[], over: Partial<CompilerPlaylist> = {}): CompilerPlaylist => ({ id, name: id, order: 'manual', items: slideIds.map((s) => ({ kind: 'slide' as const, slideId: s })), ...over });
const weekly = (id: string, target: string, blocks: CompilerSchedule['weeklyBlocks'], type: 'screen' | 'group' = 'screen', priority = 0): CompilerSchedule => ({ id, targetType: type, targetId: target, kind: 'weekly', weeklyBlocks: blocks, oneTimeBlocks: [], priority });
const once = (id: string, target: string, blocks: CompilerSchedule['oneTimeBlocks'], type: 'screen' | 'group' = 'screen'): CompilerSchedule => ({ id, targetType: type, targetId: target, kind: 'oneTime', weeklyBlocks: [], oneTimeBlocks: blocks, priority: 0 });
const base = { screenId: 's1', groupIds: ['g1'], timezone: 'America/Chicago' };
const CHI = (iso: string) => new Date(iso);

describe('compileTimeline', () => {
  it('falls back to the screen default playlist, then org default, then black', () => {
    const slides = [slide('a'), slide('b')];
    const t1 = compileTimeline({ ...base, from: CHI('2026-12-20T00:00:00Z'), horizonDays: 1, slides, playlists: [pl('p1', ['a']), pl('p2', ['b'])], schedules: [], screenDefaultPlaylistId: 'p1', orgDefaultPlaylistId: 'p2' });
    expect(t1.segments).toHaveLength(1);
    expect(t1.segments[0].level).toBe('screenDefault');
    const t2 = compileTimeline({ ...base, from: CHI('2026-12-20T00:00:00Z'), horizonDays: 1, slides, playlists: [pl('p2', ['b'])], schedules: [], orgDefaultPlaylistId: 'p2' });
    expect(t2.segments[0].level).toBe('orgDefault');
    const t3 = compileTimeline({ ...base, from: CHI('2026-12-20T00:00:00Z'), horizonDays: 1, slides, playlists: [], schedules: [] });
    expect(t3.segments[0].level).toBe('none');
    expect(t3.segments[0].sequence).toEqual([]);
  });

  it('plays weekly blocks in the screen time zone and resumes the default in gaps', () => {
    // Sunday Dec 20 2026, 9:00–11:00 AM Central = 15:00–17:00Z
    const t = compileTimeline({ ...base, from: CHI('2026-12-20T00:00:00Z'), horizonDays: 2, slides: [slide('a'), slide('b')], playlists: [pl('pre', ['a']), pl('def', ['b'])],
      schedules: [weekly('w', 's1', [{ id: 'b1', daysOfWeek: [0], start: '09:00', end: '11:00', playlistId: 'pre' }])], screenDefaultPlaylistId: 'def' });
    const during = segmentAt(t, CHI('2026-12-20T16:00:00Z'))!;
    expect(during.playlistId).toBe('pre');
    expect(during.from).toBe('2026-12-20T15:00:00.000Z');
    expect(during.to).toBe('2026-12-20T17:00:00.000Z');
    expect(segmentAt(t, CHI('2026-12-20T18:00:00Z'))!.playlistId).toBe('def');
    expect(segmentAt(t, CHI('2026-12-20T10:00:00Z'))!.playlistId).toBe('def');
  });

  it('one-time overrides beat weekly and the weekly schedule resumes after', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-23T00:00:00Z'), horizonDays: 3, slides: [slide('a'), slide('x')], playlists: [pl('wk', ['a']), pl('xmas', ['x'])],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: '08:00', end: '22:00', playlistId: 'wk' }]),
        once('o', 's1', [{ id: 'o1', name: 'Christmas Eve', startsAt: '2026-12-24T21:00:00Z', endsAt: '2026-12-25T02:00:00Z', playlistId: 'xmas' }])] });
    expect(segmentAt(t, CHI('2026-12-24T20:59:00Z'))!.playlistId).toBe('wk');
    const s = segmentAt(t, CHI('2026-12-24T22:00:00Z'))!;
    expect(s.playlistId).toBe('xmas');
    expect(s.level).toBe('screenOneTime');
    expect(s.blockName).toBe('Christmas Eve');
    // 02:00Z = 8 PM CST: weekly block (8 AM–10 PM) resumes
    expect(segmentAt(t, CHI('2026-12-25T02:30:00Z'))!.playlistId).toBe('wk');
  });

  it('applies precedence: screen one-time > group one-time > screen weekly > group weekly', () => {
    const slides = ['1', '2', '3', '4'].map((i) => slide(i));
    const playlists = ['1', '2', '3', '4'].map((i) => pl('p' + i, [i]));
    const everyDay = [0, 1, 2, 3, 4, 5, 6];
    const sched = [
      weekly('gw', 'g1', [{ id: 'a', daysOfWeek: everyDay, start: '00:00', end: '24:00', playlistId: 'p4' }], 'group'),
      weekly('sw', 's1', [{ id: 'b', daysOfWeek: everyDay, start: '12:00', end: '14:00', playlistId: 'p3' }]),
      once('go', 'g1', [{ id: 'c', startsAt: '2026-12-21T19:00:00Z', endsAt: '2026-12-21T21:00:00Z', playlistId: 'p2' }], 'group'),
      once('so', 's1', [{ id: 'd', startsAt: '2026-12-21T20:00:00Z', endsAt: '2026-12-21T20:30:00Z', playlistId: 'p1' }]),
    ];
    const t = compileTimeline({ ...base, timezone: 'UTC', from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides, playlists, schedules: sched });
    expect(segmentAt(t, CHI('2026-12-21T05:00:00Z'))!.level).toBe('groupWeekly');
    expect(segmentAt(t, CHI('2026-12-21T12:30:00Z'))!.level).toBe('screenWeekly');
    expect(segmentAt(t, CHI('2026-12-21T19:30:00Z'))!.level).toBe('groupOneTime');
    expect(segmentAt(t, CHI('2026-12-21T20:10:00Z'))!.level).toBe('screenOneTime');
    expect(segmentAt(t, CHI('2026-12-21T20:40:00Z'))!.level).toBe('groupOneTime');
  });

  it('ignores schedules that target other screens or groups', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('a')], playlists: [pl('p', ['a'])],
      schedules: [weekly('w', 'other', [{ id: 'b', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00', playlistId: 'p' }]), weekly('w2', 'g9', [{ id: 'b', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00', playlistId: 'p' }], 'group')] });
    expect(t.segments[0].level).toBe('none');
  });

  it('splits a block when a slide window opens or closes partway through', () => {
    const t = compileTimeline({ ...base, timezone: 'UTC', from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('always'), slide('event', { window: { startsAt: '2026-12-21T10:00:00Z', endsAt: '2026-12-21T12:00:00Z' } })],
      playlists: [pl('p', ['always', 'event'])], schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [1], start: '08:00', end: '14:00', playlistId: 'p' }])] });
    const blocks = t.segments.filter((s) => s.level === 'screenWeekly');
    expect(blocks.map((b) => b.sequence.map((e) => e.slideId).join(','))).toEqual(['always', 'always,event', 'always']);
    expect(blocks[1].from).toBe('2026-12-21T10:00:00.000Z');
    expect(blocks[1].loopSec).toBe(20);
  });

  it('handles daysOfWeek and timeOfDay windows (only before and after services)', () => {
    const lobby = slide('welcome', { window: { daysOfWeek: [0], timeOfDay: [{ start: '08:00', end: '09:30' }, { start: '11:30', end: '12:30' }] } });
    const t = compileTimeline({ ...base, from: CHI('2026-12-20T00:00:00Z'), horizonDays: 2, slides: [lobby, slide('fill')], playlists: [pl('p', ['welcome', 'fill'])], screenDefaultPlaylistId: 'p' });
    const at = (iso: string) => segmentAt(t, CHI(iso))!.sequence.map((e) => e.slideId).join(',');
    expect(at('2026-12-20T13:00:00Z')).toBe('fill'); // 7:00 AM: before the first range
    expect(at('2026-12-20T14:30:00Z')).toBe('welcome,fill'); // 8:30 AM
    expect(at('2026-12-20T16:00:00Z')).toBe('fill'); // 10:00 AM: between services
    expect(at('2026-12-20T17:45:00Z')).toBe('welcome,fill'); // 11:45 AM
    expect(at('2026-12-21T14:30:00Z')).toBe('fill'); // Monday: wrong day
  });

  it('skips drafts, pending and archived slides', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('a'), slide('b', { status: 'pending' }), slide('c', { status: 'draft' }), slide('d', { status: 'archived' })], playlists: [pl('p', ['a', 'b', 'c', 'd'])], screenDefaultPlaylistId: 'p' });
    expect(t.segments[0].sequence.map((e) => e.slideId)).toEqual(['a']);
  });

  it('falls through when the active playlist is empty because every window has closed', () => {
    const closed = slide('old', { window: { endsAt: '2026-01-01T00:00:00Z' } });
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [closed, slide('b')], playlists: [pl('wk', ['old']), pl('def', ['b'])],
      schedules: [weekly('w', 's1', [{ id: 'x', daysOfWeek: [0, 1, 2, 3, 4, 5, 6], start: '00:00', end: '24:00', playlistId: 'wk' }])], screenDefaultPlaylistId: 'def' });
    expect(t.segments[0].level).toBe('screenDefault');
  });

  it('expands tag rules and de-duplicates slides', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('z', { tags: ['lobby'], title: 'Zed' }), slide('a', { tags: ['lobby'], title: 'Alpha' }), slide('m')],
      playlists: [{ id: 'p', name: 'p', order: 'manual', items: [{ kind: 'slide', slideId: 'm' }, { kind: 'tag', tag: 'lobby' }, { kind: 'slide', slideId: 'a' }] }], screenDefaultPlaylistId: 'p' });
    expect(t.segments[0].sequence.map((e) => e.slideId)).toEqual(['m', 'a', 'z']);
  });

  it('shuffles deterministically', () => {
    const slides = ['a', 'b', 'c', 'd', 'e', 'f'].map((i) => slide(i));
    const mk = () => compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides, playlists: [pl('p', slides.map((s) => s.id), { order: 'shuffle' })], screenDefaultPlaylistId: 'p' }).segments[0].sequence.map((e) => e.slideId).join('');
    expect(mk()).toBe(mk());
    expect(mk()).not.toBe('abcdef');
  });

  it('handles overnight weekly blocks', () => {
    const t = compileTimeline({ ...base, timezone: 'UTC', from: CHI('2026-12-21T00:00:00Z'), horizonDays: 3, slides: [slide('a')], playlists: [pl('p', ['a'])],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [1], start: '22:00', end: '02:00', playlistId: 'p' }])] });
    expect(segmentAt(t, CHI('2026-12-21T23:00:00Z'))!.level).toBe('screenWeekly');
    expect(segmentAt(t, CHI('2026-12-22T01:00:00Z'))!.level).toBe('screenWeekly');
    expect(segmentAt(t, CHI('2026-12-22T03:00:00Z'))!.level).toBe('none');
  });

  it('handles back-to-back one-time blocks without a gap', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('a'), slide('b')], playlists: [pl('p1', ['a']), pl('p2', ['b'])],
      schedules: [once('o', 's1', [{ id: '1', startsAt: '2026-12-21T10:00:00Z', endsAt: '2026-12-21T11:00:00Z', playlistId: 'p1' }, { id: '2', startsAt: '2026-12-21T11:00:00Z', endsAt: '2026-12-21T12:00:00Z', playlistId: 'p2' }])] });
    expect(segmentAt(t, CHI('2026-12-21T10:59:59Z'))!.playlistId).toBe('p1');
    expect(segmentAt(t, CHI('2026-12-21T11:00:00Z'))!.playlistId).toBe('p2');
    const active = t.segments.filter((s) => s.level === 'screenOneTime');
    expect(active).toHaveLength(2);
    expect(active[0].to).toBe(active[1].from);
  });

  it('keeps wall-clock block times across the spring-forward weekend (US, Mar 8 2026)', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-03-07T00:00:00Z'), horizonDays: 3, slides: [slide('a')], playlists: [pl('p', ['a'])],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [0, 6], start: '09:00', end: '11:00', playlistId: 'p' }])] });
    const blocks = t.segments.filter((s) => s.level === 'screenWeekly');
    // Saturday is CST (UTC−6): 15:00Z; Sunday is CDT (UTC−5): 14:00Z
    expect(blocks[0].from).toBe('2026-03-07T15:00:00.000Z');
    expect(blocks[1].from).toBe('2026-03-08T14:00:00.000Z');
    expect(Date.parse(blocks[1].to) - Date.parse(blocks[1].from)).toBe(2 * 3600_000);
  });

  it('keeps wall-clock block times across the fall-back weekend (US, Nov 1 2026)', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-10-31T00:00:00Z'), horizonDays: 3, slides: [slide('a')], playlists: [pl('p', ['a'])],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [0, 6], start: '09:00', end: '11:00', playlistId: 'p' }])] });
    const blocks = t.segments.filter((s) => s.level === 'screenWeekly');
    expect(blocks[0].from).toBe('2026-10-31T14:00:00.000Z'); // CDT
    expect(blocks[1].from).toBe('2026-11-01T15:00:00.000Z'); // CST
  });

  it('a block that spans the DST change is 1 h longer or shorter in real time', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-03-08T00:00:00Z'), horizonDays: 1, slides: [slide('a')], playlists: [pl('p', ['a'])],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [0], start: '00:30', end: '04:30', playlistId: 'p' }])] });
    const b = t.segments.find((s) => s.level === 'screenWeekly')!;
    expect((Date.parse(b.to) - Date.parse(b.from)) / 3600_000).toBe(3); // 4 wall hours, 3 real hours
  });

  it('slide time-of-day windows follow wall-clock time across DST', () => {
    const evening = slide('evening', { window: { timeOfDay: [{ start: '18:00', end: '20:00' }] } });
    const run = (from: string) => compileTimeline({ ...base, from: CHI(from), horizonDays: 1, slides: [evening], playlists: [pl('p', ['evening'])], screenDefaultPlaylistId: 'p' });
    const before = run('2026-03-07T12:00:00Z').segments.find((s) => s.sequence.length)!;
    const after = run('2026-03-09T12:00:00Z').segments.find((s) => s.sequence.length)!;
    expect(before.from).toBe('2026-03-08T00:00:00.000Z'); // 18:00 CST
    expect(after.from).toBe('2026-03-09T23:00:00.000Z'); // 18:00 CDT
  });

  it('attaches stream takeover to a block', () => {
    const t = compileTimeline({ ...base, from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('a')], playlists: [pl('p', ['a'])], streams: [{ id: 'st', url: 'https://x/live.m3u8' }],
      schedules: [weekly('w', 's1', [{ id: 'b', daysOfWeek: [1], start: '10:00', end: '11:00', playlistId: 'p', streamAssetId: 'st' }])] });
    const s = t.segments.find((x) => x.streamTakeover)!;
    expect(s.streamTakeover!.url).toBe('https://x/live.m3u8');
    expect(s.sequence).toHaveLength(1);
  });

  it('entryAt loops from the segment start', () => {
    const t = compileTimeline({ ...base, timezone: 'UTC', from: CHI('2026-12-21T00:00:00Z'), horizonDays: 1, slides: [slide('a'), slide('b', { durationSec: 5 })], playlists: [pl('p', ['a', 'b'])], screenDefaultPlaylistId: 'p' });
    const seg = t.segments[0];
    expect(entryAt(seg, CHI('2026-12-21T00:00:09Z'))!.entry.slideId).toBe('a');
    expect(entryAt(seg, CHI('2026-12-21T00:00:12Z'))!.entry.slideId).toBe('b');
    expect(entryAt(seg, CHI('2026-12-21T00:00:16Z'))!.entry.slideId).toBe('a');
  });

  it('merges identical neighbours', () => {
    const t = compileTimeline({ ...base, timezone: 'UTC', from: CHI('2026-12-21T00:00:00Z'), horizonDays: 2, slides: [slide('a', { window: { daysOfWeek: [0, 1, 2, 3, 4, 5, 6] } })], playlists: [pl('p', ['a'])], screenDefaultPlaylistId: 'p' });
    expect(t.segments).toHaveLength(1);
  });
});
