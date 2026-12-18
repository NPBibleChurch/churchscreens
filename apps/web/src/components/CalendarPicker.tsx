import * as React from 'react';
import { DateTime } from 'luxon';
import type { CalEvent } from '@churchscreens/shared';
import { Button, Select, Switch, TextField } from '../ds';
import { Dialog, ErrorNote, Spinner } from '../ui';
import { useOrgQuery } from '../lib/session';

export interface PickOpts { useImage: boolean; leadDays: number; endMode: 'end' | 'end-of-day' }

/** "Sun, Dec 21 · 6:00 PM · Fellowship Hall" */
export const eventLabel = (e: Pick<CalEvent, 'startsAt' | 'allDay' | 'location'>, tz: string) => {
  const d = DateTime.fromISO(e.startsAt, { zone: tz });
  return [d.toFormat('ccc, LLL d'), e.allDay ? null : d.toFormat('h:mm a'), e.location || null].filter(Boolean).join(' · ');
};

/** Lists upcoming Planning Center events and lets the editor start a slide from one. */
export function CalendarPicker({ open, onClose, onPick, tz, defaults }: { open: boolean; onClose: () => void; onPick: (e: CalEvent, o: PickOpts) => void; tz: string; defaults: { leadDays: number; endMode: 'end' | 'end-of-day' } }) {
  const [q, setQ] = React.useState(''); const [dq, setDq] = React.useState('');
  React.useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  const res = useOrgQuery<{ events: CalEvent[] }>(['cal-events', dq], `/calendar/events?days=120${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, { enabled: open });
  const [sel, setSel] = React.useState<CalEvent | null>(null);
  const [useImage, setUseImage] = React.useState(true); const [lead, setLead] = React.useState(String(defaults.leadDays)); const [endMode, setEndMode] = React.useState(defaults.endMode);
  React.useEffect(() => { if (open) { setSel(null); setLead(String(defaults.leadDays)); setEndMode(defaults.endMode); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => { if (sel) setUseImage(!!sel.imageUrl); }, [sel]);
  const events = res.data?.events ?? [];
  let lastDay = '';
  return (
    <Dialog open={open} onClose={onClose} title="Start from a calendar event" wide
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!sel} onClick={() => sel && onPick(sel, { useImage: useImage && !!sel.imageUrl, leadDays: Math.max(0, Math.min(120, Number(lead) || 0)), endMode })}>Use this event</Button></>}>
      <div className="flex flex-col gap-4">
        <TextField label="Search events" placeholder="Name, place or description" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-4">
          <div role="listbox" aria-label="Upcoming events" className="min-w-0 overflow-auto rounded-lg border border-line" style={{ flex: '1 1 280px', maxHeight: 360 }}>
            {res.isLoading ? <div className="p-6"><Spinner /></div> : res.error ? <div className="p-4"><ErrorNote error={res.error} /></div> : !events.length ? <p className="body p-4 text-muted">No upcoming events match.</p> : events.map((e) => {
              const day = DateTime.fromISO(e.startsAt, { zone: tz }).toFormat('cccc, LLL d'); const head = day !== lastDay; lastDay = day; const on = sel?.id === e.id;
              return (
                <React.Fragment key={e.id}>
                  {head && <div className="caption bg-sunk px-3 py-1 text-muted">{day}</div>}
                  <button type="button" role="option" aria-selected={on} onClick={() => setSel(e)} className={`block w-full px-3 py-2 text-left ${on ? 'bg-pine-soft' : 'hover:bg-sunk'}`}>
                    <span className="body-strong block truncate">{e.name}</span>
                    <span className="caption block truncate text-muted">{e.allDay ? 'All day' : DateTime.fromISO(e.startsAt, { zone: tz }).toFormat('h:mm a')}{e.location ? ` · ${e.location}` : ''}{e.recurrence ? ` · ${e.recurrence}` : ''}</span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          <div className="flex min-w-0 flex-col gap-3" style={{ flex: '1 1 260px' }}>
            {sel ? (
              <>
                {sel.imageUrl && <img src={sel.imageUrl} alt="" referrerPolicy="no-referrer" className="w-full rounded-lg border border-line object-cover" style={{ aspectRatio: '16 / 9' }} />}
                <div><span className="body-strong block">{sel.name}</span><span className="caption block text-muted">{eventLabel(sel, tz)}</span>{sel.summary && <p className="caption mt-1 text-muted">{sel.summary.slice(0, 200)}</p>}</div>
                {sel.imageUrl ? <Switch label="Use the event’s image as the graphic" checked={useImage} onChange={setUseImage} /> : <p className="caption text-faint">This event has no image. You will choose the graphic next.</p>}
                <TextField label="Start showing (days before)" type="number" min={0} max={120} value={lead} onChange={(e) => setLead(e.target.value)} />
                <Select label="Stop showing" value={endMode} onChange={(e) => setEndMode(e.target.value as any)} options={[{ value: 'end-of-day', label: 'At the end of the event day' }, { value: 'end', label: 'When the event ends' }]} />
              </>
            ) : <p className="body text-muted">Pick an event to see its details. The slide’s title, subtitle, tags and run window are filled in from it.</p>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
