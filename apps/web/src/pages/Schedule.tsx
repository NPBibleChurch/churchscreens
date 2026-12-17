import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Badge, Banner, Button, Card, ScheduleBlock, Select, TextField } from '../ds';
import { Dialog, Empty, ErrorNote, IconButton, PageHeader, Spinner, useConfirm, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';
import { DOW, fmtHM, fmtHour, fromLocalInput, rid, toLocalInput } from '../lib/time';

const TONES = ['pine', 'sage', 'plum', 'candle'] as const;
const PX = 36;
const SPECIAL = 'special' as const;

export function SchedulePage() {
  const { org, can } = useSession();
  const tz = org!.timezone;
  const screens = useOrgQuery<any[]>(['screens'], '/screens');
  const groups = useOrgQuery<any[]>(['groups'], '/screen-groups');
  const playlists = useOrgQuery<any[]>(['playlists'], '/playlists');
  const schedules = useOrgQuery<any[]>(['schedules'], '/schedules');
  const [sp] = useSearchParams();
  const [screenId, setScreenId] = React.useState('');
  const [week, setWeek] = React.useState(Number(sp.get('week') ?? 0) || 0);
  const [dlg, setDlg] = React.useState<null | { kind: 'weekly' | 'oneTime'; edit?: { schedule: any; blockId: string } }>(null);
  React.useEffect(() => { if (!screenId && screens.data?.length) setScreenId((screens.data.find((s) => s.name === sp.get('screen')) ?? screens.data[0]).id); }, [screens.data, screenId, sp]);
  const screen = screens.data?.find((s) => s.id === screenId);
  const start = React.useMemo(() => { const n = DateTime.now().setZone(tz).startOf('day'); return n.minus({ days: n.weekday % 7 }).plus({ weeks: week }); }, [tz, week]);
  const end = start.plus({ days: 7 });
  const tl = useOrgQuery<any>(['timeline', screenId, start.toISODate()], `/screens/${screenId}/timeline?from=${encodeURIComponent(start.toUTC().toISO()!)}&to=${encodeURIComponent(end.toUTC().toISO()!)}`, { enabled: !!screenId });

  if (screens.isLoading || playlists.isLoading) return <Spinner />;
  if (screens.isError) return <ErrorNote error={screens.error} />;
  if (!screens.data?.length) return <><PageHeader title="Schedule" sub="Weekly blocks pick the playlist. One-time schedules win while they run." /><Empty icon="schedule" title="Pair a screen first">Schedules belong to screens. Pair one on the Screens page.</Empty></>;

  // Colours are assigned per playlist so a playlist looks the same all week.
  const plIds = (playlists.data ?? []).map((p) => p.id);
  const toneOf = (pid: string) => TONES[Math.max(0, plIds.indexOf(pid)) % TONES.length];
  const blocks = (tl.data?.segments ?? []).filter((g: any) => !/Default$/.test(g.level) && g.playlistId !== null || g.streamTakeover);
  type Cell = { name: string; tone: string; from: DateTime; to: DateTime; key: string; pid: string; special: boolean };
  const byDay: Cell[][] = Array.from({ length: 7 }, () => []);
  for (const g of blocks) {
    const special = /OneTime/i.test(g.level) || !!g.streamTakeover;
    for (let d = 0; d < 7; d++) {
      const ds = start.plus({ days: d }), de = ds.plus({ days: 1 });
      const a = DateTime.max(DateTime.fromISO(g.from).setZone(tz), ds), b = DateTime.min(DateTime.fromISO(g.to).setZone(tz), de);
      if (b > a) byDay[d].push({ name: g.streamTakeover ? 'Livestream' : g.playlistName ?? 'Playlist', tone: special ? SPECIAL : toneOf(g.playlistId), from: a, to: b, key: `${g.from}-${d}`, pid: g.playlistId, special });
    }
  }
  const hoursOf = (c: Cell) => ({ s: c.from.diff(c.from.startOf('day'), 'hours').hours, e: c.to.diff(c.to.startOf('day'), 'hours').hours || (c.to > c.from.startOf('day') ? 24 : 0) });
  let START = 6, END = 22;
  for (const day of byDay) for (const c of day) { const { s, e } = hoursOf(c); START = Math.min(START, Math.floor(s)); END = Math.max(END, Math.ceil(e)); }
  const H = (END - START) * PX;
  const hourLabels: number[] = []; for (let h = START; h <= END - 2; h += 2) hourLabels.push(h);
  const legend: { cls: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const day of byDay) for (const c of day) { const k = c.special ? SPECIAL : c.pid; if (!seen.has(k)) { seen.add(k); legend.push({ cls: `cs-block cs-block-${c.special ? SPECIAL : c.tone}`, name: c.special ? 'One-time' : c.name }); } }
  const today = DateTime.now().setZone(tz);
  const label = start.month === end.minus({ days: 1 }).month ? `${start.toFormat('LLL d')} – ${end.minus({ days: 1 }).toFormat('d, yyyy')}` : `${start.toFormat('LLL d')} – ${end.minus({ days: 1 }).toFormat('LLL d, yyyy')}`;

  const mine = (schedules.data ?? []).filter((s) => (s.targetType === 'screen' && s.targetId === screenId) || (s.targetType === 'group' && screen?.groupIds?.includes(s.targetId)));
  const weeklyRows = mine.filter((s) => s.kind === 'weekly').flatMap((s) => s.weeklyBlocks.map((b: any) => ({ s, b })));
  const oneRows = mine.filter((s) => s.kind === 'oneTime').flatMap((s) => s.oneTimeBlocks.map((b: any) => ({ s, b }))).sort((a, b) => a.b.startsAt.localeCompare(b.b.startsAt));
  const plName = (id: string) => playlists.data?.find((p) => p.id === id)?.name ?? 'Missing playlist';
  const defaultPl = screen?.defaultPlaylistId ? plName(screen.defaultPlaylistId) : playlists.data?.find((p) => p.isOrgDefault)?.name;

  return (
    <>
      <PageHeader title="Schedule" sub="Weekly blocks pick the playlist. One-time schedules win while they run."
        actions={<>
          <div style={{ width: 200 }}><Select label="Screen" value={screenId} onChange={(e) => setScreenId(e.target.value)} options={screens.data.map((s) => ({ value: s.id, label: s.name }))} /></div>
          {can('admin') && <><Button onClick={() => setDlg({ kind: 'oneTime' })}>Add one-time</Button><Button variant="primary" icon="plus" onClick={() => setDlg({ kind: 'weekly' })}>Add block</Button></>}
        </>} />
      <Card flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="flex items-center gap-1">
            <Button size="sm" iconOnly icon="chevron-left" aria-label="Previous week" onClick={() => setWeek(week - 1)} />
            <Button size="sm" iconOnly icon="chevron-right" aria-label="Next week" onClick={() => setWeek(week + 1)} />
            <span className="heading-2 ml-2">{label}</span>
            {week !== 0 && <Button size="sm" variant="ghost" onClick={() => setWeek(0)}>This week</Button>}
          </div>
          <div className="caption flex flex-wrap gap-3 text-muted">
            {legend.map((l) => <span key={l.name} className="inline-flex items-center gap-1.5"><span className={l.cls} style={{ width: 12, height: 12, padding: 0, borderRadius: 'var(--radius-xs)' }} />{l.name}</span>)}
          </div>
        </div>
        <div className="overflow-x-auto overflow-y-hidden">
          <div className="grid" style={{ minWidth: 860, gridTemplateColumns: '64px repeat(7, minmax(0, 1fr))' }}>
            <div className="border-b border-line" />
            {byDay.map((_, d) => {
              const day = start.plus({ days: d });
              return <div key={d} className="border-b border-l border-line p-2 text-center"><div className="overline text-faint">{DOW[d]}</div><div className="heading-2" style={{ color: day.hasSame(today, 'day') ? 'var(--candle-ink)' : 'var(--ink)' }}>{day.day}</div></div>;
            })}
            <div className="relative" style={{ height: H }}>{hourLabels.map((h) => <span key={h} className="caption mono absolute right-2 text-faint" style={{ top: Math.max(2, (h - START) * PX - 7), fontSize: 11, lineHeight: '14px' }}>{fmtHour(h)}</span>)}</div>
            {byDay.map((cells, d) => (
              <div key={d} className="relative border-l border-line" style={{ height: H, background: `repeating-linear-gradient(to bottom, transparent 0, transparent ${2 * PX - 1}px, var(--line) ${2 * PX - 1}px, var(--line) ${2 * PX}px)` }}>
                {cells.map((c) => {
                  const { s, e } = hoursOf(c);
                  return (
                    <div key={c.key} className="blockwrap absolute" style={{ top: (s - START) * PX + 2, left: 4, right: 4, height: Math.max(18, (e - s) * PX - 4) }}>
                      <ScheduleBlock name={c.name} time={`${fmtHour(s)} – ${e >= 24 ? '12 AM' : fmtHour(e)}`} tone={c.tone as any} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {tl.isLoading && <div className="px-4 pb-3"><Spinner label="Building the week" /></div>}
      </Card>
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '2 1 420px' }}>
          <Card title="Weekly blocks" flush>
            {weeklyRows.length === 0 ? <p className="body px-5 py-4 text-muted">No weekly blocks. The screen plays its default playlist all day.</p> : (
              <div className="cs-list">
                {weeklyRows.map(({ s, b }) => (
                  <div key={s.id + b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="flex min-w-0 flex-col"><span className="body-strong">{b.daysOfWeek.length === 7 ? 'Every day' : [...b.daysOfWeek].sort().map((d: number) => DOW[d]).join(', ')} · {fmtHM(b.start)} – {fmtHM(b.end)}</span><span className="caption text-faint">→ {plName(b.playlistId)}{s.targetType === 'group' ? ' · from a group schedule' : ''}</span></div>
                    {can('admin') && <div className="flex"><IconButton name="edit" label="Edit block" onClick={() => setDlg({ kind: 'weekly', edit: { schedule: s, blockId: b.id } })} /></div>}
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="One-time schedules" flush>
            {oneRows.length === 0 ? <p className="body px-5 py-4 text-muted">Nothing special planned. Add one for Christmas Eve, a funeral, or a special service.</p> : (
              <div className="cs-list">
                {oneRows.map(({ s, b }) => {
                  const a = DateTime.fromISO(b.startsAt).setZone(tz), z = DateTime.fromISO(b.endsAt).setZone(tz), now = DateTime.now();
                  const status = z < now ? ['Ended', 'neutral'] : a <= now ? ['Running', 'live'] : a < start.plus({ days: 7 }) && a >= start ? ['This week', 'pending'] : ['Upcoming', 'special'];
                  return (
                    <div key={s.id + b.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="flex min-w-0 flex-col"><span className="body-strong">{b.name ?? 'One-time schedule'}</span><span className="caption text-faint">{a.toFormat('ccc, LLL d · h:mm')} – {z.toFormat(a.hasSame(z, 'day') ? 'h:mm a' : 'ccc, LLL d · h:mm a')} → {b.streamAssetId ? 'Livestream' : plName(b.playlistId)}</span></div>
                      <div className="flex items-center gap-2"><Badge tone={status[1] as any}>{status[0]}</Badge>{can('admin') && <IconButton name="edit" label="Edit one-time schedule" onClick={() => setDlg({ kind: 'oneTime', edit: { schedule: s, blockId: b.id } })} />}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
        <div className="min-w-0" style={{ flex: '1 1 280px' }}>
          <Card title="Between blocks">
            <p className="body text-muted">{defaultPl ? <>Gaps play the default playlist, <strong className="text-ink">{defaultPl}</strong>.</> : 'No default playlist is set, so the screen shows black in the gaps.'} With no default, the screen shows black.</p>
          </Card>
        </div>
      </div>
      {dlg && <BlockDialog {...dlg} screens={screens.data!} groups={groups.data ?? []} playlists={playlists.data ?? []} schedules={schedules.data ?? []} screenId={screenId} tz={tz} onClose={() => setDlg(null)} />}
    </>
  );
}

function BlockDialog({ kind, edit, screens, groups, playlists, schedules, screenId, tz, onClose }: { kind: 'weekly' | 'oneTime'; edit?: { schedule: any; blockId: string }; screens: any[]; groups: any[]; playlists: any[]; schedules: any[]; screenId: string; tz: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, node] = useConfirm();
  const existing = edit ? (kind === 'weekly' ? edit.schedule.weeklyBlocks : edit.schedule.oneTimeBlocks).find((b: any) => b.id === edit.blockId) : null;
  const [target, setTarget] = React.useState(edit ? `${edit.schedule.targetType}:${edit.schedule.targetId}` : `screen:${screenId}`);
  const [pid, setPid] = React.useState(existing?.playlistId ?? playlists[0]?.id ?? '');
  const [days, setDays] = React.useState<number[]>(existing?.daysOfWeek ?? [0]);
  const [st, setSt] = React.useState(existing?.start ?? '09:00');
  const [en, setEn] = React.useState(existing?.end ?? '12:00');
  const [name, setName] = React.useState(existing?.name ?? '');
  const defStart = DateTime.now().setZone(tz).plus({ days: 1 }).set({ hour: 18, minute: 0 });
  const [from, setFrom] = React.useState(existing ? toLocalInput(existing.startsAt, tz) : defStart.toFormat("yyyy-LL-dd'T'HH:mm"));
  const [to, setTo] = React.useState(existing ? toLocalInput(existing.endsAt, tz) : defStart.plus({ hours: 3 }).toFormat("yyyy-LL-dd'T'HH:mm"));
  const [err, setErr] = React.useState('');
  const [tt, tid] = target.split(':') as ['screen' | 'group', string];
  const doc = edit?.schedule ?? schedules.find((s) => s.targetType === tt && s.targetId === tid && s.kind === kind);
  const save = async (remove = false) => {
    setErr('');
    try {
      const blocks: any[] = (kind === 'weekly' ? doc?.weeklyBlocks : doc?.oneTimeBlocks) ?? [];
      const mkBlock = kind === 'weekly'
        ? { id: existing?.id ?? rid(), daysOfWeek: [...days].sort(), start: st, end: en, playlistId: pid }
        : { id: existing?.id ?? rid(), name: name || undefined, startsAt: fromLocalInput(from, tz), endsAt: fromLocalInput(to, tz), playlistId: pid };
      if (kind === 'weekly' && !remove && days.length === 0) throw new Error('Pick at least one day.');
      const next = remove ? blocks.filter((b) => b.id !== existing.id) : existing ? blocks.map((b) => (b.id === existing.id ? mkBlock : b)) : [...blocks, mkBlock];
      const body = { targetType: tt, targetId: tid, kind, name: doc?.name ?? undefined, priority: doc?.priority ?? 0, weeklyBlocks: kind === 'weekly' ? next : doc?.weeklyBlocks ?? [], oneTimeBlocks: kind === 'oneTime' ? next : doc?.oneTimeBlocks ?? [] };
      if (doc) await oapi.put(`/schedules/${doc.id}`, body); else await oapi.post('/schedules', body);
      toast(remove ? 'Block removed.' : 'Schedule saved.'); await qc.invalidateQueries({ queryKey: ['o'] }); onClose();
    } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <>
      <Dialog open onClose={onClose} title={`${existing ? 'Edit' : 'Add'} ${kind === 'weekly' ? 'weekly block' : 'one-time schedule'}`}
        footer={<>{existing && <Button variant="danger" onClick={async () => { if (await confirm('Remove this block?', 'The screen falls back to the next level of the schedule.', 'Remove')) save(true); }}>Remove</Button>}<span className="grow" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={() => save()}>Save</Button></>}>
        {err && <Banner tone="offline">{err}</Banner>}
        <Select label="Applies to" value={target} onChange={(e) => setTarget(e.target.value)} disabled={!!edit} options={[...screens.map((s) => ({ value: `screen:${s.id}`, label: s.name })), ...groups.map((g) => ({ value: `group:${g.id}`, label: `Group: ${g.name}` }))]} />
        {kind === 'oneTime' && <TextField label="Name" placeholder="Christmas Eve" value={name} onChange={(e) => setName(e.target.value)} />}
        <Select label="Playlist" value={pid} onChange={(e) => setPid(e.target.value)} options={playlists.map((p) => ({ value: p.id, label: p.name }))} />
        {kind === 'weekly' ? (
          <>
            <fieldset className="m-0 border-0 p-0"><legend className="body-strong mb-2">Days</legend>
              <div className="flex flex-wrap gap-2">{DOW.map((d, i) => { const on = days.includes(i); return <button type="button" key={d} aria-pressed={on} onClick={() => setDays(on ? days.filter((x) => x !== i) : [...days, i])} className={`body-strong rounded-md border px-3 py-1.5 ${on ? 'border-pine bg-pine-soft text-pine-ink' : 'border-line bg-surface text-muted hover:bg-sunk'}`}>{d}</button>; })}</div>
            </fieldset>
            <div className="grid grid-cols-2 gap-4"><TextField label="Starts" type="time" value={st} onChange={(e) => setSt(e.target.value)} /><TextField label="Ends" type="time" value={en} onChange={(e) => setEn(e.target.value)} hint="An end before the start runs past midnight." /></div>
          </>
        ) : (
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}><TextField label="Starts" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /><TextField label="Ends" type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        )}
        <p className="caption text-faint">Times are in {tz.replace(/_/g, ' ')}.</p>
      </Dialog>
      {node}
    </>
  );
}
