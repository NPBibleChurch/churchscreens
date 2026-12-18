import * as React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Badge, Button, SlideCard, Tabs, TextField, SegmentedControl } from '../ds';
import { Check, Empty, ErrorNote, Ico, PageHeader, Spinner, useConfirm, useDebounced, useToast } from '../ui';
import { oapi, errMsg } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';

const TABS = [['all', 'All'], ['live', 'Live'], ['pending', 'Pending'], ['drafts', 'Drafts'], ['archived', 'Archived']] as const;

export function SlidesPage() {
  const [sp, setSp] = useSearchParams();
  const status = sp.get('status') ?? 'all';
  const view = sp.get('view') ?? 'grid';
  const tag = sp.get('tag') ?? '';
  const expiring = sp.get('expiring') === '1';
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q);
  const { can } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, confirmNode] = useConfirm();
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const pcoSet = useOrgQuery<any>(['org'], '/org').data?.settings?.pco; const pcoOn = !!pcoSet?.connected && pcoSet?.options?.boardEnabled !== false;
  const res = useOrgQuery<any>(['slides', status, dq, tag, expiring], `/slides?status=${status}${expiring ? '&expiring=1' : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}`);
  const counts = res.data?.counts;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v && v !== 'all' && v !== 'grid') n.set(k, v); else n.delete(k); setSp(n, { replace: true }); setSel(new Set()); };
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const bulk = async (action: string, extra: any = {}) => {
    try {
      const r = await oapi.post('/slides/bulk', { ids: [...sel], action, ...extra });
      toast(`Updated ${r.updated} slide${r.updated === 1 ? '' : 's'}.`); setSel(new Set()); qc.invalidateQueries({ queryKey: ['o'] });
    } catch (e) { toast(errMsg(e), 'offline'); }
  };
  const ids = (res.data?.items ?? []).map((s: any) => s.id);
  return (
    <>
      <PageHeader title="Slides" sub="Announcements play only while published and inside their run window."
        actions={can('editor') && <div className="flex gap-2"><Button onClick={() => nav('/slides/design')}>Design a slide</Button>{pcoOn && <Button onClick={() => nav('/slides/calendar')}>This week at church</Button>}<Button variant="primary" icon="plus" onClick={() => nav('/slides/new')}>New slide</Button></div>} />
      {expiring && <div className="flex items-center gap-2"><Badge tone="pending">Ending in the next 7 days</Badge><Button size="sm" variant="ghost" onClick={() => set('expiring', '')}>Show all</Button></div>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0" style={{ flex: '1 1 420px' }}>
          <Tabs label="Slide status" value={status}
            items={TABS.map(([id, label]) => ({ id, label, count: counts?.[id], ...(id === 'pending' && counts?.pending ? { tone: 'pending' as const } : {}) }))}
            onChange={(id) => set('status', id)} />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <SegmentedControl label="View" options={[{ value: 'grid', label: 'Grid' }, { value: 'calendar', label: 'Calendar' }]} value={view} onChange={(v) => set('view', v)} />
          <div style={{ width: 260 }}><TextField label="Search" type="search" placeholder="Title or tag" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
      </div>
      {res.data?.tags?.length > 0 && view === 'grid' && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Filter by tag">
          <Ico name="tag" size={16} />
          {res.data.tags.map((t: string) => (
            <button key={t} onClick={() => set('tag', tag === t ? '' : t)} aria-pressed={tag === t} className={`caption rounded-full border px-2.5 py-0.5 ${tag === t ? 'border-pine bg-pine-soft text-pine-ink' : 'border-line text-muted hover:bg-sunk'}`}>{t}</button>
          ))}
        </div>
      )}
      {sel.size > 0 && can('editor') && (
        <div role="toolbar" aria-label="Bulk actions" className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-md border border-line bg-raised px-4 py-2" style={{ boxShadow: 'var(--shadow-2)', background: 'var(--surface-raised)' }}>
          <span className="body-strong">{sel.size} selected</span>
          <span className="grow" />
          {can('admin') && <><Button size="sm" onClick={() => bulk('extend', { extendDays: 7 })}>Extend 1 week</Button>
            <Button size="sm" onClick={() => { const t = prompt('Add tag to selected slides'); if (t) bulk('tag', { tags: [t] }); }}>Add tag</Button>
            <Button size="sm" onClick={async () => { if (await confirm('End these slides now?', 'Their run window will end immediately. They stay in the library.', 'End now')) bulk('expire'); }}>End now</Button></>}
          <Button size="sm" onClick={() => bulk('pause')}>Pause</Button>
          <Button size="sm" onClick={() => bulk('resume')}>Resume</Button>
          <Button size="sm" variant="danger" onClick={async () => { if (await confirm(`Archive ${sel.size} slide${sel.size === 1 ? '' : 's'}?`, 'They stop playing everywhere. You can restore them later.', 'Archive')) bulk('archive'); }}>Archive</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>Clear</Button>
        </div>
      )}
      {res.isLoading ? <Spinner /> : res.isError ? <ErrorNote error={res.error} /> : view === 'calendar' ? <CalendarView /> : res.data.items.length === 0 ? (
        <Empty icon="slides" title={dq || tag || status !== 'all' ? 'No slides match' : 'No slides yet'} action={can('editor') && !dq && status === 'all' ? <Button variant="primary" icon="plus" onClick={() => nav('/slides/new')}>Create the first slide</Button> : undefined}>
          {dq || tag || status !== 'all' ? 'Try a different tab or search.' : 'A slide is a graphic plus when it should run. Upload one to get started.'}
        </Empty>
      ) : (
        <>
          {can('editor') && <div className="-mb-2"><Check label="Select all" checked={sel.size === ids.length && ids.length > 0} onChange={(v) => setSel(v ? new Set(ids) : new Set())} /></div>}
          <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))' }}>
            {res.data.items.map((s: any) => (
              <div key={s.id} className="relative">
                {can('editor') && (
                  <label className="absolute left-3 top-3 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm bg-surface/90 shadow-1" title="Select">
                    <input type="checkbox" aria-label={`Select ${s.title}`} checked={sel.has(s.id)} onChange={() => toggle(s.id)} style={{ accentColor: 'var(--pine)' }} />
                  </label>
                )}
                <a href={`/slides/${s.id}`} className="block rounded-lg focus-visible:outline-2" aria-label={`Open ${s.title}`}>
                  <SlideCard title={s.title} kicker={s.kicker ?? undefined} image={s.asset?.posterUrl ?? s.asset?.previewUrl} color="var(--pine-800)" statuses={s.statuses} window={s.windowText} playlists={s.playlists || '—'} />
                </a>
              </div>
            ))}
          </div>
        </>
      )}
      {confirmNode}
    </>
  );
}

function CalendarView() {
  const { org } = useSession();
  const tz = org!.timezone;
  const [month, setMonth] = React.useState(() => DateTime.now().setZone(tz).startOf('month'));
  const from = month.startOf('week').minus({ days: 1 }), to = month.endOf('month').endOf('week').plus({ days: 1 });
  const res = useOrgQuery<any[]>(['calendar', month.toISODate()], `/slides/calendar?from=${encodeURIComponent(from.toUTC().toISO()!)}&to=${encodeURIComponent(to.toUTC().toISO()!)}`);
  const days: DateTime[] = [];
  for (let d = month.startOf('week').minus({ days: 1 }).startOf('day'); d <= to; d = d.plus({ days: 1 })) { if (d.weekday === 7 || days.length) days.push(d); }
  const grid = days.slice(0, Math.ceil(days.length / 7) * 7);
  const runsOn = (s: any, d: DateTime) => {
    const a = s.startsAt ? DateTime.fromISO(s.startsAt).setZone(tz) : null, b = s.endsAt ? DateTime.fromISO(s.endsAt).setZone(tz) : null;
    if (a && d.endOf('day') < a) return false; if (b && d.startOf('day') > b) return false;
    if (s.daysOfWeek?.length && !s.daysOfWeek.includes(d.weekday % 7)) return false;
    return true;
  };
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Button size="sm" iconOnly icon="chevron-left" aria-label="Previous month" onClick={() => setMonth(month.minus({ months: 1 }))} />
        <Button size="sm" iconOnly icon="chevron-right" aria-label="Next month" onClick={() => setMonth(month.plus({ months: 1 }))} />
        <span className="heading-2 ml-2">{month.toFormat('LLLL yyyy')}</span>
      </div>
      <div className="grid grid-cols-7 border-b border-line bg-sunk">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="overline px-2 py-1.5 text-faint">{d}</div>)}</div>
      <div className="grid grid-cols-7">
        {grid.map((d) => {
          const items = (res.data ?? []).filter((s) => runsOn(s, d));
          return (
            <div key={d.toISODate()} className="min-h-24 border-b border-r border-line p-1.5" style={{ opacity: d.month === month.month ? 1 : 0.5 }}>
              <div className={`caption mb-1 ${d.hasSame(DateTime.now().setZone(tz), 'day') ? 'font-bold text-candle-ink' : 'text-faint'}`}>{d.day}</div>
              <div className="flex flex-col gap-0.5">
                {items.slice(0, 3).map((s) => <a key={s.id} href={`/slides/${s.id}`} className="caption truncate rounded-xs bg-pine-soft px-1.5 py-0.5 text-pine-ink" title={s.title}>{s.title}</a>)}
                {items.length > 3 && <span className="caption text-faint">+{items.length - 3} more</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
