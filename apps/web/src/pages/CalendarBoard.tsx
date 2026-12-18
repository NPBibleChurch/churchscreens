import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { BoardConfigSchema, type BoardConfig } from '@churchscreens/shared';
import { Banner, Button, Card, SegmentedControl, Select, Switch, TextField } from '../ds';
import { AssetPicker } from '../components/AssetPicker';
import { TagPicker } from '../components/TagPicker';
import { Crumbs, ErrorNote, PageHeader, Spinner, useConfirm, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';

const LOOKS: { name: string; bg: string; bg2: string | null; text: string; accent: string }[] = [
  { name: 'Pine', bg: '#123b30', bg2: '#1f6f5a', text: '#ffffff', accent: '#f2a93b' },
  { name: 'Midnight', bg: '#101a33', bg2: '#27407a', text: '#ffffff', accent: '#7fd1ff' },
  { name: 'Ember', bg: '#3a1410', bg2: '#8a2f1d', text: '#fff6ee', accent: '#ffc46b' },
  { name: 'Slate', bg: '#1d2127', bg2: null, text: '#f4f5f7', accent: '#6ee7b7' },
  { name: 'Paper', bg: '#f6f1e7', bg2: null, text: '#1f2a24', accent: '#b4541a' },
];
const lift = (hex: string, t = 0.22) => { const n = parseInt(hex.slice(1), 16); const c = (v: number) => Math.round(v + (255 - v) * t).toString(16).padStart(2, '0'); return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`; };
const num = (v: string, lo: number, hi: number, d: number) => Math.max(lo, Math.min(hi, Math.round(Number(v)) || d));

/** Create or edit a "This week at church" slide that redraws itself from Planning Center. */
export function CalendarBoardPage() {
  const { id } = useParams(); const isNew = !id;
  const nav = useNavigate(); const qc = useQueryClient(); const toast = useToast(); const [confirm, confirmNode] = useConfirm();
  const { org, can } = useSession();
  const pcoQ = useOrgQuery<any>(['org'], '/org');
  const connected = !!pcoQ.data?.settings?.pco?.connected;
  const enabled = pcoQ.data?.settings?.pco?.options?.boardEnabled !== false;
  const tags = useOrgQuery<any[]>(['pco-tags'], '/calendar/tags', { enabled: connected });
  const boardQ = useOrgQuery<any>(['board', id], `/calendar-boards/${id}`, { enabled: !isNew });
  const slideQ = useOrgQuery<any>(['slide', id], `/slides/${id}`, { enabled: !isNew });
  const [cfg, setCfg] = React.useState<BoardConfig>(() => BoardConfigSchema.parse({}));
  const [words, setWords] = React.useState('');
  const [meta, setMeta] = React.useState({ title: '', durationSec: '15' });
  const [loaded, setLoaded] = React.useState(isNew);
  const [bgPick, setBgPick] = React.useState(false); const [bgName, setBgName] = React.useState('');
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState('');
  React.useEffect(() => { if (boardQ.data && slideQ.data && !loaded) { setCfg(boardQ.data.config); setWords(boardQ.data.config.filters.excludeWords.join(', ')); setMeta({ title: slideQ.data.title, durationSec: String(slideQ.data.durationSec ?? 15) }); setLoaded(true); } }, [boardQ.data, slideQ.data, loaded]);

  const set = <K extends keyof BoardConfig>(k: K, v: BoardConfig[K]) => setCfg((c) => ({ ...c, [k]: v }));
  const sub = <K extends 'range' | 'show' | 'style' | 'filters' | 'empty'>(k: K, p: Partial<BoardConfig[K]>) => setCfg((c) => ({ ...c, [k]: { ...c[k], ...p } }));
  const full = React.useMemo<BoardConfig>(() => ({ ...cfg, filters: { ...cfg.filters, excludeWords: words.split(',').map((w) => w.trim()).filter(Boolean) } }), [cfg, words]);

  // Live preview, drawn by the same code that draws the slide.
  const [img, setImg] = React.useState(''); const [pv, setPv] = React.useState<{ shown: number; total: number } | null>(null); const [pvErr, setPvErr] = React.useState(''); const [pvBusy, setPvBusy] = React.useState(false);
  React.useEffect(() => {
    if (!connected || !enabled || !loaded) return; let dead = false;
    const t = setTimeout(async () => {
      setPvBusy(true);
      try { const r = await oapi.post<any>('/calendar-boards/preview', { config: full }); if (!dead) { setImg(r.image); setPv({ shown: r.shown, total: r.total }); setPvErr(''); } }
      catch (e) { if (!dead) setPvErr(errMsg(e)); } finally { if (!dead) setPvBusy(false); }
    }, 450);
    return () => { dead = true; clearTimeout(t); };
  }, [full, connected, enabled, loaded]);

  const run = async (name: string, fn: () => Promise<void>) => { setErr(''); setBusy(name); try { await fn(); } catch (e) { setErr(errMsg(e)); window.scrollTo({ top: 0, behavior: 'smooth' }); } finally { setBusy(''); } };
  const dur = num(meta.durationSec, 3, 600, 15);
  const create = () => run('save', async () => {
    const r = await oapi.post<{ slideId: string }>('/calendar-boards', { config: full, title: meta.title.trim() || full.title || 'This week at church', durationSec: dur, tags: ['calendar'] });
    await qc.invalidateQueries({ queryKey: ['o'] }); toast('Created as a draft. Publish it when you are ready.'); nav(`/slides/${r.slideId}`);
  });
  const save = () => run('save', async () => {
    await oapi.put(`/calendar-boards/${id}`, { config: full });
    if (meta.title.trim() && meta.title !== slideQ.data?.title || dur !== (slideQ.data?.durationSec ?? 15)) await oapi.patch(`/slides/${id}`, { title: meta.title.trim() || slideQ.data.title, durationSec: dur });
    await qc.invalidateQueries({ queryKey: ['o'] }); toast('Saved. The slide has been redrawn.');
  });
  const refresh = () => run('refresh', async () => { await oapi.post(`/calendar-boards/${id}/refresh`, {}); await qc.invalidateQueries({ queryKey: ['o'] }); toast('Checked Planning Center and redrew the slide.'); });
  const stop = async () => {
    if (!(await confirm('Stop updating this slide?', 'It stays in your library with its current picture, but it will no longer follow the calendar.', 'Stop updating'))) return;
    await run('stop', async () => { await oapi.del(`/calendar-boards/${id}`); await qc.invalidateQueries({ queryKey: ['o'] }); nav(`/slides/${id}`); });
  };

  if (pcoQ.isLoading || (!isNew && (boardQ.isLoading || slideQ.isLoading))) return <Spinner />;
  if (!isNew && (boardQ.error || slideQ.error)) return <ErrorNote error={boardQ.error ?? slideQ.error} />;
  const st = cfg.style; const b = boardQ.data; const canEdit = can('editor');
  const swatch = (l: (typeof LOOKS)[number]) => <button key={l.name} type="button" aria-label={l.name} title={l.name} onClick={() => sub('style', { bg: l.bg, bg2: st.bg2 ? (l.bg2 ?? lift(l.bg)) : null, text: l.text, accent: l.accent })} className="h-9 w-14 rounded-lg border border-line" style={{ background: st.bg2 ? `linear-gradient(135deg, ${l.bg}, ${l.bg2 ?? lift(l.bg)})` : l.bg, outline: st.bg === l.bg && st.accent === l.accent ? '2px solid var(--accent, #1f6f5a)' : 'none', outlineOffset: 2 }}><span className="block text-[11px] font-semibold" style={{ color: l.accent }}>Aa</span></button>;
  const color = (label: string, k: 'bg' | 'text' | 'accent') => <label className="flex items-center gap-2"><input type="color" aria-label={label} value={st[k]} onChange={(e) => sub('style', { [k]: e.target.value })} className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent p-0.5" /><span className="body">{label}</span></label>;

  return (
    <>
      <Crumbs items={[{ label: 'Slides', to: '/slides' }, ...(isNew ? [] : [{ label: slideQ.data?.title ?? 'Slide', to: `/slides/${id}` }]), { label: isNew ? 'This week at church' : 'Calendar layout' }]} />
      <PageHeader title={isNew ? 'This week at church' : 'Calendar layout'} sub="A slide that lists what is coming up from Planning Center and redraws itself when the calendar changes."
        actions={!isNew && canEdit && <div className="flex gap-2"><Button onClick={refresh} disabled={!!busy || !enabled}>{busy === 'refresh' ? 'Checking…' : 'Check now'}</Button><Button variant="danger" onClick={stop} disabled={!!busy}>Stop updating</Button></div>} />
      {!connected && <Banner tone="pending" title="Planning Center is not connected">{can('admin') ? <>Connect it in <a className="underline" href="/settings/planning-center" onClick={(e) => { e.preventDefault(); nav('/settings/planning-center'); }}>Settings</a> first.</> : 'Ask an admin to connect it in Settings.'}</Banner>}
      {connected && !enabled && <Banner tone="pending" title="Calendar slides are turned off">This slide is not being updated. {can('admin') ? <>Turn them back on in <a className="underline" href="/settings/planning-center" onClick={(e) => { e.preventDefault(); nav('/settings/planning-center'); }}>Settings</a>.</> : 'An admin can turn them back on in Settings.'}</Banner>}
      {err && <Banner tone="offline" title="Couldn’t save">{err}</Banner>}
      {b?.error && <Banner tone="offline" title="The last update failed">{b.error}</Banner>}
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 440px' }}>
          <Card title="Content">
            <div className="flex flex-col gap-4">
              <TextField label="Headline" value={cfg.title} maxLength={80} onChange={(e) => set('title', e.target.value)} />
              <TextField label="Small label above the headline" hint="Optional, for example your church name." value={cfg.kicker} maxLength={60} onChange={(e) => set('kicker', e.target.value)} />
              <Switch label="Show the dates it covers" checked={cfg.showDates} onChange={(v) => set('showDates', v)} />
              <SegmentedControl label="Layout" options={[{ value: 'list', label: 'List' }, { value: 'by-day', label: 'By day' }, { value: 'cards', label: 'Cards' }]} value={cfg.layout} onChange={(v) => set('layout', v as any)} />
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                <Select label="Covers" value={cfg.range.mode} onChange={(e) => sub('range', { mode: e.target.value as any })} options={[{ value: 'rolling', label: 'The next few days' }, { value: 'week', label: 'This calendar week' }]} />
                {cfg.range.mode === 'rolling'
                  ? <TextField label="Days ahead" type="number" min={1} max={60} value={String(cfg.range.days)} onChange={(e) => sub('range', { days: num(e.target.value, 1, 60, 7) })} />
                  : <Select label="Week starts on" value={String(cfg.range.weekStart)} onChange={(e) => sub('range', { weekStart: Number(e.target.value) })} options={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => ({ value: String(i), label: d }))} />}
                <TextField label="Most events to show" type="number" min={2} max={10} value={String(cfg.maxEvents)} onChange={(e) => set('maxEvents', num(e.target.value, 2, 10, 6))} />
              </div>
              <Switch label="Show repeating events once" description="A weekly service appears one time with its next date, not every week." checked={cfg.collapseRepeats} onChange={(v) => set('collapseRepeats', v)} />
            </div>
          </Card>
          <Card title="What each event shows">
            <div className="flex flex-col gap-3">
              <Switch label="Start time" checked={cfg.show.time} onChange={(v) => sub('show', { time: v })} />
              <Switch label="End time" checked={cfg.show.endTime} disabled={!cfg.show.time} onChange={(v) => sub('show', { endTime: v })} />
              <Switch label="Location" checked={cfg.show.location} onChange={(v) => sub('show', { location: v })} />
              <Switch label="Short description" checked={cfg.show.summary} onChange={(v) => sub('show', { summary: v })} />
              <Switch label="Date badge" checked={cfg.show.dateBadge} onChange={(v) => sub('show', { dateBadge: v })} />
              <Switch label="“And 3 more” line" checked={cfg.show.moreCount} onChange={(v) => sub('show', { moreCount: v })} />
              <SegmentedControl label="Time format" options={[{ value: '12h', label: '6:00 PM' }, { value: '24h', label: '18:00' }]} value={cfg.timeFormat} onChange={(v) => set('timeFormat', v as any)} />
            </div>
          </Card>
          <Card title="Look">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2"><span className="body-strong">Color scheme</span><div className="flex flex-wrap gap-2">{LOOKS.map(swatch)}</div></div>
              <div className="flex flex-wrap gap-x-6 gap-y-2">{color('Background', 'bg')}{color('Text', 'text')}{color('Accent', 'accent')}</div>
              <Switch label="Gradient background" description="Blend into a second color toward the corner." checked={!!st.bg2} onChange={(v) => sub('style', { bg2: v ? lift(st.bg) : null })} />
              {st.bg2 && <label className="flex items-center gap-2"><input type="color" aria-label="Gradient end color" value={st.bg2} onChange={(e) => sub('style', { bg2: e.target.value })} className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent p-0.5" /><span className="body">Gradient end color</span></label>}
              <div className="flex flex-wrap items-end gap-4">
                <SegmentedControl label="Font" options={[{ value: 'sans', label: 'Modern' }, { value: 'serif', label: 'Classic' }]} value={st.font} onChange={(v) => sub('style', { font: v as any })} />
                <SegmentedControl label="Text size" options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} value={st.size} onChange={(v) => sub('style', { size: v as any })} />
                <SegmentedControl label="Align" options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }]} value={st.align} onChange={(v) => sub('style', { align: v as any })} />
              </div>
              <label className="flex flex-col gap-1"><span className="body-strong">Event card strength</span><input type="range" style={{ accentColor: '#2f8f6f' }} min={0} max={40} value={st.cardOpacity} onChange={(e) => sub('style', { cardOpacity: Number(e.target.value) })} /></label>
              <div className="flex flex-wrap items-center gap-3">
                <Button icon="media" onClick={() => setBgPick(true)}>{st.bgAssetId ? 'Change background image' : 'Background image'}</Button>
                {st.bgAssetId && <Button onClick={() => { sub('style', { bgAssetId: null }); setBgName(''); }}>Remove</Button>}
                {st.bgAssetId && <span className="caption text-muted">{bgName || 'Image chosen'}</span>}
              </div>
              {st.bgAssetId && <label className="flex flex-col gap-1"><span className="body-strong">Darken the image</span><input type="range" style={{ accentColor: '#2f8f6f' }} min={0} max={90} value={st.overlay} onChange={(e) => sub('style', { overlay: Number(e.target.value) })} /></label>}
            </div>
          </Card>
          <Card title="Filters">
            <div className="flex flex-col gap-4">
              <p className="body text-muted">On top of the filters in Settings, narrow this slide down.</p>
              <TagPicker label="Only events tagged" tags={tags.data ?? []} value={cfg.filters.includeTagIds} onChange={(v) => sub('filters', { includeTagIds: v })} />
              <TagPicker label="Never show events tagged" tags={tags.data ?? []} value={cfg.filters.excludeTagIds} onChange={(v) => sub('filters', { excludeTagIds: v })} />
              <TextField label="Hide events whose name contains" hint="Separate words with commas." value={words} onChange={(e) => setWords(e.target.value)} />
            </div>
          </Card>
          <Card title="Updating">
            <div className="flex flex-col gap-4">
              <Select label="Check Planning Center" value={String(cfg.refreshMinutes)} onChange={(e) => set('refreshMinutes', Number(e.target.value))} options={[['15', 'Every 15 minutes'], ['30', 'Every 30 minutes'], ['60', 'Every hour'], ['180', 'Every 3 hours'], ['720', 'Twice a day'], ['1440', 'Once a day']].map(([value, label]) => ({ value, label }))} hint="The picture is only redrawn when something on it changes." />
              <Select label="When nothing is coming up" value={cfg.empty.mode} onChange={(e) => sub('empty', { mode: e.target.value as any })} options={[{ value: 'message', label: 'Show a message' }, { value: 'pause', label: 'Pause the slide until there are events' }]} />
              {cfg.empty.mode === 'message' && <TextField label="Message" value={cfg.empty.message} maxLength={120} onChange={(e) => sub('empty', { message: e.target.value })} />}
              <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                <TextField label="Slide name in your library" value={meta.title} placeholder={cfg.title || 'This week at church'} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />
                <TextField label="Seconds on screen" type="number" min={3} max={600} value={meta.durationSec} onChange={(e) => setMeta({ ...meta, durationSec: e.target.value })} />
              </div>
            </div>
          </Card>
          <div className="flex flex-wrap gap-2 pb-6">
            <Button variant="primary" disabled={!connected || !enabled || !canEdit || !!busy} onClick={isNew ? create : save}>{busy === 'save' ? 'Saving…' : isNew ? 'Create slide' : 'Save and redraw'}</Button>
            <Button onClick={() => nav(isNew ? '/slides' : `/slides/${id}`)}>Cancel</Button>
          </div>
        </div>
        <div className="sticky top-4 flex min-w-0 flex-col gap-2" style={{ flex: '1 1 420px' }}>
          <Card title="Preview">
            <div className="flex flex-col gap-2">
              <div className="relative overflow-hidden rounded-lg border border-line" style={{ aspectRatio: '16 / 9', background: 'var(--surface-sunk)' }}>
                {img && <img src={img} alt="Preview of the slide" className="h-full w-full object-cover" />}
                {pvBusy && <span className="caption absolute right-2 top-2 rounded bg-black/60 px-2 py-1 text-white">Updating…</span>}
              </div>
              {pvErr ? <p className="caption text-danger">{pvErr}</p> : <p className="caption text-muted">{pv ? (pv.total === 0 ? 'Nothing is coming up right now.' : `Showing ${pv.shown} of ${pv.total} upcoming ${pv.total === 1 ? 'event' : 'events'}.`) : 'Drawing…'} {!isNew && b?.lastRenderedAt && `Last redrawn ${new Date(b.lastRenderedAt).toLocaleString(undefined, { timeZone: org?.timezone })}.`}</p>}
            </div>
          </Card>
        </div>
      </div>
      <AssetPicker open={bgPick} onClose={() => setBgPick(false)} types={['image']} onPick={(a) => { sub('style', { bgAssetId: a.id }); setBgName(a.name); }} />
      {confirmNode}
    </>
  );
}
