import * as React from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { relativeTime } from '@churchscreens/shared';
import { Banner, Button, Card, SegmentedControl, TextField } from '../ds';
import { AssetPicker } from '../components/AssetPicker';
import { CalendarPicker, eventLabel, type PickOpts } from '../components/CalendarPicker';
import { Crumbs, Dialog, ErrorNote, Ico, IconButton, PageHeader, Spinner, StatusBadges, Thumb, useConfirm, useToast } from '../ui';
import { oapi, errMsg } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';
import { DOW, fromLocalInput, toLocalInput } from '../lib/time';
import { DateTime } from 'luxon';

type Win = { startsAt?: string | null; endsAt?: string | null; daysOfWeek?: number[] | null; timeOfDay?: { start: string; end: string }[] | null };
type Form = { title: string; kicker: string; assetId: string; asset: any; fit: 'cover' | 'contain'; durationSec: number | null; window: Win; tags: string[] };

export function SlideEditorPage() {
  const { id = '' } = useParams();
  const isNew = id === 'new';
  const q = useOrgQuery<any>(['slide', id], `/slides/${id}`, { enabled: !isNew });
  const { can } = useSession();
  const [sp] = useSearchParams();
  if (!isNew && q.isLoading) return <Spinner />;
  if (!isNew && q.isError) return <ErrorNote error={q.error} />;
  const s = q.data;
  if (!isNew && can('admin') && (s.pendingSubmitted || s.status === 'pending') && !sp.get('edit')) return <ReviewView slide={s} />;
  return <EditView key={`${s?.id}:${s?.assetId}`} slide={s} />;
}

// ---------------------------------------------------------------- review (mockup: Review slide)
function ReviewView({ slide: s }: { slide: any }) {
  const { org } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [note, setNote] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const tz = org!.timezone;
  const rev = s.pendingRevision;
  const isEdit = !!rev;
  const proposed = isEdit ? rev.merged : s;
  const proposedAsset = isEdit ? rev.asset : s.asset;
  const who = (isEdit ? rev.submittedByName : s.submittedBy) ?? 'Someone';
  const when = relativeTime(isEdit ? rev.submittedAt : s.submittedAt);
  const setPaused = async (pause: boolean) => {
    setBusy(true);
    try { await oapi.post(`/slides/${s.id}/${pause ? 'pause' : 'resume'}`); toast(pause ? 'Paused. It stays in its playlists but won’t play.' : 'Resumed. It plays again.'); await qc.invalidateQueries({ queryKey: ['o'] }); }
    catch (e: any) { toast(e.message ?? 'That didn’t work.', 'offline'); } finally { setBusy(false); }
  };
  const act = async (kind: 'approve' | 'reject') => {
    if (kind === 'reject' && !note.trim()) { toast('Add a note so they know what to change.', 'offline'); return; }
    setBusy(true);
    try {
      await oapi.post(`/slides/${s.id}/${kind}`, kind === 'reject' ? { note } : {});
      toast(kind === 'approve' ? 'Approved and published.' : 'Sent back with your note.');
      await qc.invalidateQueries({ queryKey: ['o'] }); nav('/slides?status=pending');
    } catch (e) { toast(errMsg(e), 'offline'); } finally { setBusy(false); }
  };
  const details = [
    ['Starts', proposed.window?.startsAt ? DateTime.fromISO(proposed.window.startsAt).setZone(tz).toFormat('ccc, LLL d, yyyy') : 'Right away'],
    ['Ends', proposed.window?.endsAt ? DateTime.fromISO(proposed.window.endsAt).setZone(tz).toFormat('ccc, LLL d, h:mm a') : 'No end date'],
    ['Days', proposed.window?.daysOfWeek?.length ? proposed.window.daysOfWeek.map((d: number) => DOW[d]).join(', ') : 'Every day'],
    ['Times', proposed.window?.timeOfDay?.length ? proposed.window.timeOfDay.map((t: any) => `${t.start}–${t.end}`).join(', ') : 'All day'],
    ['Duration', proposed.durationSec ? `${proposed.durationSec} seconds` : 'Default'],
    ['Playlists', s.playlists || '—'],
  ];
  return (
    <>
      <Crumbs items={[{ label: 'Slides', to: '/slides' }, { label: s.title }]} />
      <PageHeader title={s.title} badges={<StatusBadges statuses={s.statuses} />} />
      <Banner tone="pending" title={isEdit ? 'Edit waiting for your approval' : 'New slide waiting for your approval'}>
        {isEdit ? `${who} changed this live slide ${when}. The current version keeps playing until you approve.` : `${who} submitted this slide ${when}. It will not play until you approve it.`}
      </Banner>
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '2 1 520px' }}>
          <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
            {isEdit && <Version label="Live now" asset={s.asset} fit={s.fit} />}
            <Version label={isEdit ? 'Proposed' : 'Submitted'} asset={proposedAsset} fit={proposed.fit} glow />
          </div>
          {isEdit && (
            <Card title="What changed" flush>
              <div className="cs-list">
                {s.changes.length === 0 && <p className="body px-5 py-3 text-muted">No visible changes.</p>}
                {s.changes.map((c: any) => (
                  <div key={c.field} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                    <span className="body-strong" style={{ width: 140 }}>{c.field}</span>
                    <span className="flex flex-wrap items-center gap-2" style={{ flex: '1 1 260px' }}>
                      <span className="mono rounded-sm px-2 line-through" style={{ background: 'var(--offline-soft)', color: 'var(--offline-ink)' }}>{c.from || '—'}</span>
                      <Ico name="chevron-right" size={16} />
                      <span className="mono rounded-sm px-2" style={{ background: 'var(--live-soft)', color: 'var(--live-ink)' }}>{c.to || '—'}</span>
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 320px' }}>
          <Card title="Details (proposed)">
            <dl className="grid gap-x-3 gap-y-2" style={{ gridTemplateColumns: '96px minmax(0, 1fr)' }}>
              {details.map(([k, v]) => (<React.Fragment key={k}><dt className="body text-faint">{k}</dt><dd className="body-strong m-0">{v}</dd></React.Fragment>))}
            </dl>
          </Card>
          <Card title="Your decision">
            <div className="flex flex-col gap-4">
              <TextField label={`Note to ${who.split(' ')[0]}`} hint="Required when you reject." multiline rows={3} placeholder="e.g. Please use the new logo lockup" value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="danger" disabled={busy} onClick={() => act('reject')}>Reject</Button>
                <Button variant="primary" icon="approve" disabled={busy} onClick={() => act('approve')}>Approve &amp; publish</Button>
              </div>
            </div>
          </Card>
          <p className="caption text-faint">Need to adjust it yourself first? <a className="font-semibold text-pine-ink underline" href={`/slides/${s.id}?edit=1`}>Edit this slide</a>.{s.status === 'published' && (s.paused ? <> This slide is paused. <button type="button" className="font-semibold text-pine-ink underline" disabled={busy} onClick={() => setPaused(false)}>Resume playing</button>.</> : <> Or <button type="button" className="font-semibold text-pine-ink underline" disabled={busy} onClick={() => setPaused(true)}>pause it</button> until you’ve decided.</>)}</p>
        </div>
      </div>
    </>
  );
}

function Version({ label, asset, fit, glow }: { label: string; asset: any; fit?: string; glow?: boolean }) {
  return (
    <figure className="m-0 flex flex-col gap-2">
      <figcaption className="overline" style={{ color: glow ? 'var(--candle-ink)' : 'var(--ink-faint)' }}>{label}</figcaption>
      <Thumb asset={asset} fit={(fit as any) ?? 'cover'} className="rounded-lg" style={{ background: 'var(--pine-800)', boxShadow: glow ? 'var(--shadow-glow)' : 'none' }} />
    </figure>
  );
}

// ---------------------------------------------------------------- editor
function EditView({ slide }: { slide?: any }) {
  const { org, can } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, confirmNode] = useConfirm();
  const tz = org!.timezone;
  const isNew = !slide;
  const base = slide?.pendingRevision?.merged && !can('admin') ? slide.pendingRevision.merged : slide;
  const [f, setF] = React.useState<Form>(() => ({
    title: base?.title ?? '', kicker: base?.kicker ?? '', assetId: base?.assetId ?? '', asset: slide?.pendingRevision && !can('admin') ? slide.pendingRevision.asset : slide?.asset ?? null,
    fit: base?.fit ?? 'cover', durationSec: base?.durationSec ?? null, window: base?.window ?? {}, tags: base?.tags ?? [],
  }));
  const [pick, setPick] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [tagDraft, setTagDraft] = React.useState('');
  const upd = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  // AI assist: when the church has set up a provider, read the chosen graphic and fill only what is still blank.
  const orgQ = useOrgQuery<any>(['org'], '/org');
  const aiOn = !!orgQ.data?.settings?.ai?.configured;
  const [suggesting, setSuggesting] = React.useState(false);
  const [suggested, setSuggested] = React.useState('');
  const nameTitle = React.useRef('');
  const suggest = async (assetId: string, event?: any) => {
    setSuggesting(true); setSuggested('');
    try {
      let s: any = null;
      for (let i = 0; i < 12 && !s; i++) { // a fresh upload may still be processing
        try { s = await oapi.post<any>(`/assets/${assetId}/suggest`, event ? { event } : {}); } catch (e: any) { if (e?.code !== 'not_ready' && e?.status !== 409) throw e; await new Promise((r) => setTimeout(r, 2500)); }
      }
      if (!s) return;
      setF((x) => {
        if (x.assetId !== assetId) return x;
        const p: Partial<Form> = {};
        if ((!x.title || x.title === nameTitle.current) && s.title) p.title = s.title;
        if (!x.kicker && s.subtitle) p.kicker = s.subtitle;
        if (!x.tags.length && s.tags?.length) p.tags = s.tags;
        if (s.endsAt && !x.window.startsAt && !x.window.endsAt) p.window = { ...x.window, endsAt: s.endsAt };
        return { ...x, ...p };
      });
      setSuggested(s.endsAt ? 'Filled in from the graphic, including an end date. Check them before you save.' : 'Filled in from the graphic. Check them before you save.');
    } catch (e) { toast(errMsg(e), 'offline'); } finally { setSuggesting(false); }
  };
  // The Suggest details button shows what the model came up with, and applies the chosen parts and saves.
  const [sugg, setSugg] = React.useState<any>(null); const [pickedKeys, setPickedKeys] = React.useState<string[]>([]);
  const openSuggestions = async () => {
    const assetId = f.assetId; setSuggesting(true); setSuggested('');
    try {
      let s: any = null;
      for (let i = 0; i < 12 && !s; i++) { try { s = await oapi.post<any>(`/assets/${assetId}/suggest`, {}); } catch (e: any) { if (e?.code !== 'not_ready' && e?.status !== 409) throw e; await new Promise((r) => setTimeout(r, 2500)); } }
      if (!s) throw new Error('The graphic is still processing. Try again in a moment.');
      const rows = [
        { key: 'title', label: 'Title', cur: f.title, next: s.title ?? '' },
        { key: 'kicker', label: 'Subtitle', cur: f.kicker, next: s.subtitle ?? '' },
        { key: 'tags', label: 'Tags', cur: f.tags.join(', '), next: (s.tags ?? []).join(', ') },
        { key: 'endsAt', label: 'Stops running', cur: f.window.endsAt ? DateTime.fromISO(f.window.endsAt).setZone(tz).toFormat('ccc, LLL d, h:mm a') : '', next: s.endsAt ? DateTime.fromISO(s.endsAt).setZone(tz).toFormat('ccc, LLL d, h:mm a') : '' },
      ].filter((r) => r.next && r.next !== r.cur);
      if (!rows.length) { setSuggested('Nothing to change. The details already match what the graphic says.'); return; }
      setSugg({ s, rows, assetId }); setPickedKeys(rows.map((r) => r.key));
    } catch (e) { toast(errMsg(e), 'offline'); } finally { setSuggesting(false); }
  };
  const applySuggestions = () => {
    const s = sugg.s; const k = new Set(pickedKeys); const next: Form = { ...f, window: { ...f.window } };
    if (k.has('title')) next.title = s.title; if (k.has('kicker')) next.kicker = s.subtitle; if (k.has('tags')) next.tags = s.tags;
    if (k.has('endsAt')) next.window = { ...next.window, endsAt: s.endsAt };
    setSugg(null); setF(next); void save(undefined, next);
  };
  // Planning Center: start from a calendar event. The calendar is authoritative for the title and dates; AI assist polishes the wording.
  const pco = orgQ.data?.settings?.pco;
  const [calOpen, setCalOpen] = React.useState(false);
  const [calBusy, setCalBusy] = React.useState(false);
  const fromEvent = async (ev: any, o: PickOpts) => {
    setCalOpen(false); setCalBusy(true); setSuggested('');
    try {
      const start = DateTime.fromISO(ev.startsAt, { zone: tz });
      const end = o.endMode === 'end' && ev.endsAt ? DateTime.fromISO(ev.endsAt, { zone: tz }) : (ev.endsAt ? DateTime.fromISO(ev.endsAt, { zone: tz }) : start).endOf('day');
      const from = o.leadDays > 0 ? start.minus({ days: o.leadDays }).startOf('day') : null;
      const win = { startsAt: from && from > DateTime.now() ? from.toUTC().toISO() : null, endsAt: end.toUTC().toISO() };
      const label = eventLabel(ev, tz);
      let assetPatch: Partial<Form> = {};
      if (o.useImage) { const a = await oapi.post<any>(`/calendar/events/${encodeURIComponent(ev.id)}/image`, {}); assetPatch = { assetId: a.id, asset: a }; nameTitle.current = ''; }
      setF((x) => ({ ...x, ...assetPatch, title: ev.name, kicker: aiOn ? '' : label, tags: aiOn ? [] : x.tags, window: { ...x.window, ...win } }));
      const ctxEv = { name: ev.name, startsAt: ev.startsAt, endsAt: ev.endsAt, allDay: ev.allDay, location: ev.location, summary: ev.summary };
      if (aiOn) {
        try {
          const s = assetPatch.assetId ? await (async () => { for (let i = 0; i < 12; i++) { try { return await oapi.post<any>(`/assets/${assetPatch.assetId}/suggest`, { event: ctxEv }); } catch (e: any) { if (e?.code !== 'not_ready' && e?.status !== 409) throw e; await new Promise((r) => setTimeout(r, 2500)); } } return null; })() : await oapi.post<any>('/calendar/describe', { event: ctxEv });
          setF((x) => ({ ...x, title: s?.title || x.title, kicker: s?.subtitle || label, tags: s?.tags?.length ? s.tags : x.tags }));
        } catch { setF((x) => ({ ...x, kicker: x.kicker || label })); }
      }
      setSuggested(assetPatch.assetId ? 'Filled in from Planning Center, including its image. Check the details before you save.' : 'Filled in from Planning Center. Choose a graphic, then check the details before you save.');
    } catch (e) { toast(errMsg(e), 'offline'); } finally { setCalBusy(false); }
  };
  const boardQ = useOrgQuery<any>(['board', slide?.id], `/calendar-boards/${slide?.id}`, { enabled: !!slide?.id && !!pco?.connected });
  const board = boardQ.data;
  const w = f.window;
  const setW = (p: Partial<Win>) => upd({ window: { ...w, ...p } });
  const status = slide?.status as string | undefined;
  const locked = !can('admin') && status === 'pending';
  const archived = status === 'archived';
  const admin = can('admin');

  const body = (g: Form = f) => ({
    assetId: g.assetId, title: g.title.trim(), kicker: g.kicker.trim() || null, fit: g.fit, durationSec: g.asset?.type === 'video' ? null : g.durationSec || null,
    window: { startsAt: g.window.startsAt ?? null, endsAt: g.window.endsAt ?? null, daysOfWeek: g.window.daysOfWeek?.length ? g.window.daysOfWeek : null, timeOfDay: g.window.timeOfDay?.length ? g.window.timeOfDay : null },
    tags: g.tags,
  });
  const done = async (msg: string, to?: string) => { toast(msg); await qc.invalidateQueries({ queryKey: ['o'] }); if (to) nav(to); };
  const run = async (fn: () => Promise<void>) => { setErr(''); setBusy(true); try { await fn(); } catch (e) { setErr(errMsg(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(false); } };
  const valid = f.title.trim() && f.assetId;
  // The main action is Publish (admins) or Submit for approval (editors). When neither is on offer, Save is the main action.
  const hasMainAction = admin ? isNew || status === 'draft' || status === 'pending' : isNew || status === 'draft' || (status === 'published' && !slide?.pendingSubmitted);
  const save = (after?: 'submit' | 'publish', over?: Form) => run(async () => {
    const ff = over ?? f;
    if (!(ff.title.trim() && ff.assetId)) throw new Error('Add a title and choose a graphic first.');
    if (isNew) {
      const r = await oapi.post('/slides', { ...body(ff), ...(after === 'publish' ? { publish: true } : after === 'submit' ? { submit: true } : {}) });
      await done(after === 'publish' ? 'Published.' : after === 'submit' ? 'Submitted for approval.' : 'Draft saved.', `/slides/${r.id}`);
    } else {
      await oapi.patch(`/slides/${slide.id}`, body(ff));
      if (after === 'submit') await oapi.post(`/slides/${slide.id}/submit`);
      if (after === 'publish') await oapi.post(`/slides/${slide.id}/publish`);
      await done(after === 'submit' ? 'Submitted for approval.' : after === 'publish' ? 'Published.' : 'Saved.');
    }
  });
  const post = (p: string, msg: string, to?: string) => run(async () => { await oapi.post(`/slides/${slide.id}/${p}`); await done(msg, to); });

  const presets: [string, () => void][] = [
    ['Always', () => upd({ window: {} })],
    ['Next 7 days', () => setW({ startsAt: DateTime.now().setZone(tz).startOf('day').toUTC().toISO(), endsAt: DateTime.now().setZone(tz).plus({ days: 7 }).endOf('day').toUTC().toISO() })],
    ['Through this month', () => setW({ startsAt: DateTime.now().setZone(tz).startOf('day').toUTC().toISO(), endsAt: DateTime.now().setZone(tz).endOf('month').toUTC().toISO() })],
    ['Sundays only', () => setW({ daysOfWeek: [0] })],
  ];
  const addTag = () => { const t = tagDraft.trim().toLowerCase(); if (t && !f.tags.includes(t)) upd({ tags: [...f.tags, t] }); setTagDraft(''); };

  return (
    <>
      <Crumbs items={[{ label: 'Slides', to: '/slides' }, { label: isNew ? 'New slide' : slide.title }]} />
      <PageHeader title={isNew ? 'New slide' : slide.title} badges={slide && <StatusBadges statuses={slide.statuses} />} />
      {err && <Banner tone="offline" title="Couldn’t save">{err}</Banner>}
      {slide?.reviewNote && status === 'draft' && <Banner tone="pending" title="Sent back for changes">{slide.reviewNote}</Banner>}
      {slide?.reviewNote && status === 'published' && !slide.hasPendingRevision && !admin && <Banner tone="pending" title="Your edit was sent back">{slide.reviewNote} The live version is still playing unchanged.</Banner>}
      {locked && <Banner tone="info" title="Waiting for approval">An admin is reviewing this slide. You can edit it again once it has been reviewed.</Banner>}
      {!isNew && slide.pendingRevision && !slide.pendingSubmitted && !admin && <Banner tone="info" title="Your edit isn’t submitted yet">The live version keeps playing until an admin approves your changes.</Banner>}
      {!isNew && slide.pendingSubmitted && !admin && status === 'published' && <Banner tone="pending" title="Edit waiting for approval">An admin will review your changes. The live version keeps playing.</Banner>}
      {!isNew && status === 'published' && slide.paused && <Banner tone="pending" title="This slide is paused">It stays approved and in its playlists, but screens skip it until it’s resumed.</Banner>}
      {!isNew && board && <Banner tone="info" title="Generated from Planning Center">This slide’s picture is redrawn automatically from your calendar, so changes to the graphic are replaced. <a className="underline" href={`/slides/calendar/${slide.id}`} onClick={(e) => { e.preventDefault(); nav(`/slides/calendar/${slide.id}`); }}>Edit the layout</a>.</Banner>}
      {archived && <Banner tone="info" title="This slide is archived">Restore it to edit or publish it.</Banner>}
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '2 1 520px' }}>
          <Card title="Graphic">
            <div className="flex flex-col gap-4">
              <Thumb asset={f.asset} fit={f.fit} className="rounded-lg" style={{ background: 'var(--surface-sunk)' }} />
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0"><span className="body-strong block truncate">{f.asset?.name ?? 'No graphic chosen'}</span>{f.asset?.meta?.width && <span className="caption text-faint">{f.asset.meta.width} × {f.asset.meta.height}</span>}</div>
                <div className="flex flex-wrap items-end gap-3">
                  <SegmentedControl label="Fit" options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Fit' }]} value={f.fit} onChange={(v) => upd({ fit: v as any })} />
                  {f.asset?.design && <Button disabled={locked || archived} onClick={() => nav(`/slides/design?asset=${f.assetId}${slide ? `&slide=${slide.id}` : ''}`)}>Edit design</Button>}
                  {isNew && <Button onClick={() => nav('/slides/design')}>Design one</Button>}
                  {isNew && pco?.connected && <Button disabled={calBusy} onClick={() => setCalOpen(true)}>{calBusy ? 'Importing…' : 'From calendar'}</Button>}
                  <Button disabled={locked || archived} icon="media" onClick={() => setPick(true)}>{f.assetId ? 'Change graphic' : 'Choose graphic'}</Button>
                  {aiOn && f.assetId && f.asset?.type !== 'stream' && <Button disabled={locked || archived || suggesting} onClick={() => void openSuggestions()}>{suggesting ? 'Reading…' : 'Suggest details'}</Button>}
                </div>
                {suggested && <p className="caption text-muted">{suggested}</p>}
              </div>
            </div>
          </Card>
          <Card title="Run window">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Presets">
                {presets.map(([l, fn]) => <Button key={l} size="sm" disabled={locked || archived} onClick={fn}>{l}</Button>)}
              </div>
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
                <TextField label="Starts" type="datetime-local" hint={`Time zone: ${tz.replace(/_/g, ' ')}`} value={toLocalInput(w.startsAt, tz)} onChange={(e) => setW({ startsAt: fromLocalInput(e.target.value, tz) })} disabled={locked || archived} />
                <TextField label="Ends" type="datetime-local" hint="Leave empty to run until you take it down." value={toLocalInput(w.endsAt, tz)} onChange={(e) => setW({ endsAt: fromLocalInput(e.target.value, tz) })} disabled={locked || archived} />
              </div>
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="body-strong mb-2">Days</legend>
                <div className="flex flex-wrap gap-2">
                  {DOW.map((d, i) => {
                    const on = w.daysOfWeek?.includes(i);
                    return <button key={d} type="button" aria-pressed={!!on} disabled={locked || archived} onClick={() => { const cur = new Set(w.daysOfWeek ?? []); on ? cur.delete(i) : cur.add(i); setW({ daysOfWeek: [...cur].sort() }); }}
                      className={`body-strong rounded-md border px-3 py-1.5 ${on ? 'border-pine bg-pine-soft text-pine-ink' : 'border-line bg-surface text-muted hover:bg-sunk'}`}>{d}</button>;
                  })}
                </div>
                <span className="caption text-faint">{w.daysOfWeek?.length ? 'Plays only on the days selected.' : 'None selected means every day.'}</span>
              </fieldset>
              <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="body-strong mb-2">Times of day</legend>
                {(w.timeOfDay ?? []).map((t, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <TextField label="From" type="time" value={t.start} onChange={(e) => setW({ timeOfDay: w.timeOfDay!.map((x, j) => j === i ? { ...x, start: e.target.value } : x) })} />
                    <TextField label="To" type="time" value={t.end} onChange={(e) => setW({ timeOfDay: w.timeOfDay!.map((x, j) => j === i ? { ...x, end: e.target.value } : x) })} />
                    <IconButton name="trash" label="Remove time range" onClick={() => setW({ timeOfDay: w.timeOfDay!.filter((_, j) => j !== i) })} />
                  </div>
                ))}
                {!w.timeOfDay?.length && <span className="caption text-faint">All day.</span>}
                <div><Button size="sm" icon="plus" disabled={locked || archived} onClick={() => setW({ timeOfDay: [...(w.timeOfDay ?? []), { start: '08:00', end: '12:00' }] })}>Add a time range</Button></div>
              </fieldset>
            </div>
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 320px' }}>
          <Card title="Details">
            <div className="flex flex-col gap-4">
              <TextField label="Title" required value={f.title} onChange={(e) => upd({ title: e.target.value })} disabled={locked || archived} />
              <TextField label="Subtitle" hint="Shown in the library. Not drawn on the screen." value={f.kicker} onChange={(e) => upd({ kicker: e.target.value })} disabled={locked || archived} />
              {f.asset?.type !== 'video' && <TextField label="Seconds on screen" type="number" min={1} max={3600} placeholder="Playlist default" value={f.durationSec ?? ''} onChange={(e) => upd({ durationSec: e.target.value ? Number(e.target.value) : null })} />}
              <div className="flex flex-col gap-2">
                <span className="body-strong">Tags</span>
                <div className="flex flex-wrap gap-1.5">
                  {f.tags.map((t) => <span key={t} className="caption inline-flex items-center gap-1 rounded-full bg-pine-soft py-0.5 pl-2.5 pr-1 text-pine-ink">{t}<button type="button" aria-label={`Remove ${t}`} className="rounded-full p-0.5 hover:bg-black/10" onClick={() => upd({ tags: f.tags.filter((x) => x !== t) })}><Ico name="x" size={12} /></button></span>)}
                </div>
                <div className="flex items-end gap-2"><div className="grow"><TextField label="Add a tag" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } }} placeholder="e.g. lobby" /></div><Button onClick={addTag}>Add</Button></div>
                <span className="caption text-faint">Playlists can include every slide with a tag.</span>
              </div>
            </div>
          </Card>
          <Card title="Actions">
            <div className="flex flex-col gap-2">
              {!locked && !archived && (
                <>
                  <Button variant={hasMainAction ? 'secondary' : 'primary'} disabled={busy || !valid} onClick={() => save()}>{isNew || status === 'draft' ? 'Save draft' : 'Save changes'}</Button>
                  {admin
                    ? (isNew || status === 'draft' || status === 'pending') && <Button variant="primary" icon="approve" disabled={busy || !valid} onClick={() => save('publish')}>Publish now</Button>
                    : (isNew || status === 'draft' || (status === 'published' && !slide.pendingSubmitted)) && <Button variant="primary" disabled={busy || !valid} onClick={() => save('submit')}>Submit for approval</Button>}
                </>
              )}
              {!isNew && status === 'published' && (admin || slide.mine) && (slide.paused
                ? <Button variant="primary" icon="approve" disabled={busy} onClick={() => post('resume', 'Resumed. It plays again.')}>Resume playing</Button>
                : <Button disabled={busy} onClick={() => post('pause', 'Paused. It stays in its playlists but won’t play.')}>Pause</Button>)}
              {!isNew && !archived && <Button disabled={busy} onClick={async () => { if (await confirm('Archive this slide?', 'It stops playing everywhere. You can restore it later.', 'Archive')) post('archive', 'Archived.', '/slides'); }}>Archive</Button>}
              {archived && admin && <Button variant="primary" disabled={busy} onClick={() => post('restore', 'Restored as a draft.')}>Restore</Button>}
              {!isNew && admin && (status === 'draft' || archived) && <Button variant="danger" disabled={busy} onClick={async () => { if (await confirm('Delete this slide?', 'This can’t be undone.', 'Delete')) run(async () => { await oapi.del(`/slides/${slide.id}`); await done('Deleted.', '/slides'); }); }}>Delete</Button>}
              {!isNew && slide.playlists && <p className="caption text-faint">In: {slide.playlists}</p>}
            </div>
          </Card>
        </div>
      </div>
      <AssetPicker open={pick} onClose={() => setPick(false)} onPick={(a) => { const nt = a.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '); nameTitle.current = f.title ? '' : nt; upd({ assetId: a.id, asset: a, title: f.title || nt }); if (aiOn && a.type !== 'stream') void suggest(a.id); }} />
      <Dialog open={!!sugg} onClose={() => setSugg(null)} title="Suggested details"
        footer={<><Button onClick={() => setSugg(null)}>Cancel</Button><Button variant="primary" disabled={!pickedKeys.length || busy} onClick={applySuggestions}>{isNew ? 'Apply and save draft' : 'Apply and save'}</Button></>}>
        {sugg && <div className="flex flex-col gap-3">
          <p className="body text-muted">Read from the graphic. Untick anything you don’t want. Applying fills these in and saves the slide.</p>
          {sugg.rows.map((r: any) => (
            <label key={r.key} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3">
              <input type="checkbox" className="mt-1" checked={pickedKeys.includes(r.key)} onChange={(e) => setPickedKeys((k) => e.target.checked ? [...k, r.key] : k.filter((x) => x !== r.key))} />
              <span className="min-w-0 flex-1"><span className="body-strong block">{r.label}</span>
                <span className="body block">{r.next}</span>
                <span className="caption block text-faint">{r.cur ? `Now: ${r.cur}` : 'Now: empty'}</span></span>
            </label>
          ))}
        </div>}
      </Dialog>
      {pco?.connected && <CalendarPicker open={calOpen} onClose={() => setCalOpen(false)} onPick={(e, o) => void fromEvent(e, o)} tz={tz} defaults={{ leadDays: pco.options.leadDays, endMode: pco.options.endMode }} />}
      {confirmNode}
    </>
  );
}
