import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Badge, Banner, Button, Card, SegmentedControl, Select, Switch, TextField } from '../ds';
import { Dialog, Empty, ErrorNote, Ico, IconButton, PageHeader, Spinner, Thumb, useConfirm, useDebounced, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';
import { fromLocalInput, toLocalInput } from '../lib/time';

type Item = { kind: 'slide'; slideId: string } | { kind: 'tag'; tag: string };

export function PlaylistsPage() {
  const list = useOrgQuery<any[]>(['playlists'], '/playlists');
  const { can } = useSession();
  const [sel, setSel] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  React.useEffect(() => { if (!sel && list.data?.length) setSel(list.data[0].id); }, [list.data, sel]);
  const create = async () => {
    try { const p = await oapi.post('/playlists', { name, items: [], order: 'manual' }); await qc.invalidateQueries({ queryKey: ['o'] }); setSel(p.id); setCreating(false); setName(''); toast('Playlist created.'); } catch (e) { toast(errMsg(e), 'offline'); }
  };
  return (
    <>
      <PageHeader title="Playlists" sub="A playlist is an ordered loop of slides. Tag rules pull in every live slide with a tag."
        actions={can('admin') && <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>New playlist</Button>} />
      {list.isLoading ? <Spinner /> : list.isError ? <ErrorNote error={list.error} /> : list.data!.length === 0 ? (
        <Empty icon="playlists" title="No playlists yet" action={can('admin') && <Button variant="primary" onClick={() => setCreating(true)}>Create a playlist</Button>}>Playlists decide which slides play, and in what order. Schedules decide when.</Empty>
      ) : (
        <div className="flex flex-wrap items-start gap-6">
          <div className="min-w-0" style={{ flex: '1 1 260px', maxWidth: 360 }}>
            <Card title="All playlists" flush>
              <div className="cs-list" role="listbox" aria-label="Playlists">
                {list.data!.map((p) => (
                  <button key={p.id} role="option" aria-selected={sel === p.id} onClick={() => setSel(p.id)} className={`flex w-full flex-col gap-0.5 px-5 py-3 text-left ${sel === p.id ? 'bg-pine-soft' : 'hover:bg-sunk'}`}>
                    <span className="flex items-center gap-2"><span className="body-strong truncate">{p.name}</span>{p.isOrgDefault && <Badge tone="brand">Default</Badge>}</span>
                    <span className="caption text-faint">{p.liveSlideCount} live slide{p.liveSlideCount === 1 ? '' : 's'}{p.order === 'shuffle' ? ' · shuffled' : ''}{p.screens.length ? ` · ${p.screens.join(', ')}` : ''}</span>
                  </button>
                ))}
              </div>
            </Card>
          </div>
          <div className="min-w-0" style={{ flex: '3 1 520px' }}>{sel && <Editor key={sel} id={sel} onDeleted={() => setSel(null)} />}</div>
        </div>
      )}
      <Dialog open={creating} onClose={() => setCreating(false)} title="New playlist" footer={<><Button onClick={() => setCreating(false)}>Cancel</Button><Button variant="primary" disabled={!name.trim()} onClick={create}>Create</Button></>}>
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Pre-service loop" onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) create(); }} />
      </Dialog>
    </>
  );
}

function Editor({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const q = useOrgQuery<any>(['playlist', id], `/playlists/${id}`);
  const slides = useOrgQuery<any>(['slides', 'all-for-playlists'], '/slides?status=all');
  const { can, org } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, confirmNode] = useConfirm();
  const [name, setName] = React.useState('');
  const [items, setItems] = React.useState<Item[]>([]);
  const [order, setOrder] = React.useState<'manual' | 'shuffle'>('manual');
  const [isDefault, setIsDefault] = React.useState(false);
  const [dirty, setDirty] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [dragIdx, setDragIdx] = React.useState<number | null>(null);
  const loaded = React.useRef('');
  React.useEffect(() => {
    if (!q.data) return;
    const sig = q.data.updatedAt + id;
    if (loaded.current === sig && dirty) return;
    setName(q.data.name); setItems(q.data.items); setOrder(q.data.order); setIsDefault(!!q.data.isOrgDefault); setDirty(false); loaded.current = sig;
  }, [q.data]); // eslint-disable-line
  const admin = can('admin');
  const slideById = (sid: string) => q.data?.slides?.[sid] ?? slides.data?.items?.find((s: any) => s.id === sid);
  const edit = (fn: () => void) => { fn(); setDirty(true); };
  const move = (from: number, to: number) => edit(() => setItems((a) => { const n = [...a]; const [x] = n.splice(from, 1); n.splice(to, 0, x); return n; }));
  const save = async () => {
    setErr('');
    try { await oapi.put(`/playlists/${id}`, { name, items, order, isOrgDefault: isDefault }); toast('Playlist saved.'); setDirty(false); await qc.invalidateQueries({ queryKey: ['o'] }); } catch (e) { setErr(errMsg(e)); }
  };
  const del = async () => {
    if (!(await confirm(`Delete “${name}”?`, 'Screens and schedules using it will need another playlist.', 'Delete'))) return;
    try { await oapi.del(`/playlists/${id}`); toast('Playlist deleted.'); await qc.invalidateQueries({ queryKey: ['o'] }); onDeleted(); } catch (e) { setErr(errMsg(e)); }
  };
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const used = new Set(items.filter((i) => i.kind === 'slide').map((i: any) => i.slideId));
  const addable = (slides.data?.items ?? []).filter((s: any) => s.status !== 'archived' && !used.has(s.id));
  const tags: string[] = slides.data?.tags ?? [];
  return (
    <div className="flex flex-col gap-6">
      {err && <Banner tone="offline">{err}</Banner>}
      <Card title="Playlist" action={admin && <div className="flex gap-2"><Button variant="danger" size="sm" onClick={del}>Delete</Button><Button variant="primary" size="sm" disabled={!dirty} onClick={save}>Save changes</Button></div>}>
        <div className="flex flex-col gap-4">
          <div className="grid items-end gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            <TextField label="Name" value={name} disabled={!admin} onChange={(e) => edit(() => setName(e.target.value))} />
            <SegmentedControl label="Order" options={[{ value: 'manual', label: 'In order' }, { value: 'shuffle', label: 'Shuffle' }]} value={order} onChange={(v) => admin && edit(() => setOrder(v as any))} />
          </div>
          <Switch label="Org default" description="Plays between scheduled blocks on screens that have no default of their own." checked={isDefault} disabled={!admin} onChange={(v) => edit(() => setIsDefault(v))} />
        </div>
      </Card>
      <Card title={`Slides (${items.length})`} flush action={admin && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Add a slide" className="body rounded-md border border-line-strong bg-surface px-2 py-1.5" value="" onChange={(e) => { if (e.target.value) edit(() => setItems([...items, { kind: 'slide', slideId: e.target.value }])); }}>
            <option value="">Add a slide…</option>{addable.map((s: any) => <option key={s.id} value={s.id}>{s.title}{s.status !== 'published' ? ` (${s.status})` : ''}</option>)}
          </select>
          <select aria-label="Add a tag rule" className="body rounded-md border border-line-strong bg-surface px-2 py-1.5" value="" onChange={(e) => { if (e.target.value) edit(() => setItems([...items, { kind: 'tag', tag: e.target.value }])); }}>
            <option value="">Add a tag rule…</option>{tags.map((t) => <option key={t} value={t}>Tag: {t}</option>)}
          </select>
        </div>)}>
        {items.length === 0 ? <p className="body px-5 py-6 text-muted">Empty. Add slides or a tag rule above. An empty playlist falls through to the next one in the schedule.</p> : (
          <ol className="cs-list m-0 list-none p-0">
            {items.map((it, i) => {
              const s = it.kind === 'slide' ? slideById(it.slideId) : null;
              return (
                <li key={i} draggable={admin} onDragStart={() => setDragIdx(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragIdx != null && dragIdx !== i) move(dragIdx, i); setDragIdx(null); }}
                  className="flex items-center gap-3 px-5 py-2.5" style={{ opacity: dragIdx === i ? 0.4 : 1 }}>
                  {admin && <span className="cursor-grab text-faint" aria-hidden="true"><Ico name="grip" /></span>}
                  <span className="caption w-5 text-right text-faint">{i + 1}</span>
                  {it.kind === 'slide' ? <Thumb asset={s?.asset ?? (s?.posterUrl ? { previewUrl: s.posterUrl } : null)} className="w-20 shrink-0 rounded-sm" /> : <span className="flex h-[45px] w-20 shrink-0 items-center justify-center rounded-sm bg-pine-soft text-pine-ink"><Ico name="tag" /></span>}
                  <div className="flex min-w-0 grow flex-col">
                    <span className="body-strong truncate">{it.kind === 'slide' ? (s?.title ?? 'Missing slide') : `Every slide tagged “${it.tag}”`}</span>
                    <span className="caption text-faint">{it.kind === 'slide' ? (s?.status && s.status !== 'published' ? `Not playing: ${s.status}` : s?.paused ? 'Not playing: paused' : 'Slide') : 'Tag rule · updates as slides are published'}</span>
                  </div>
                  {admin && <div className="flex"><IconButton name="chevron-up" label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} /><IconButton name="chevron-down" label="Move down" disabled={i === items.length - 1} onClick={() => move(i, i + 1)} /><IconButton name="trash" label="Remove" danger onClick={() => edit(() => setItems(items.filter((_, j) => j !== i)))} /></div>}
                </li>
              );
            })}
          </ol>
        )}
      </Card>
      <Preview id={id} tz={org!.timezone} />
      {confirmNode}
    </div>
  );
}

function Preview({ id, tz }: { id: string; tz: string }) {
  const [at, setAt] = React.useState(() => DateTime.now().setZone(tz).toUTC().toISO()!);
  const dAt = useDebounced(at, 200);
  const res = useOrgQuery<any>(['playlist-preview', id, dAt], `/playlists/${id}/preview?at=${encodeURIComponent(dAt)}`);
  const base = React.useMemo(() => DateTime.now().setZone(tz).startOf('day'), [tz]);
  const mins = Math.round((DateTime.fromISO(at).setZone(tz).diff(base, 'minutes').minutes));
  return (
    <Card title="What plays when" action={<span className="caption text-faint">{DateTime.fromISO(at).setZone(tz).toFormat("ccc, LLL d 'at' h:mm a")}</span>}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div style={{ width: 240 }}><TextField label="Check a time" type="datetime-local" value={toLocalInput(at, tz)} onChange={(e) => e.target.value && setAt(fromLocalInput(e.target.value, tz)!)} /></div>
          <div className="min-w-48 grow"><label className="body-strong block pb-1" htmlFor="scrub">Time travel (next 14 days)</label><input id="scrub" type="range" min={0} max={14 * 24 * 60} step={15} value={Math.max(0, Math.min(14 * 24 * 60, mins))} onChange={(e) => setAt(base.plus({ minutes: Number(e.target.value) }).toUTC().toISO()!)} className="w-full" style={{ accentColor: 'var(--pine)' }} /></div>
          <Button size="sm" onClick={() => setAt(DateTime.now().toUTC().toISO()!)}>Now</Button>
        </div>
        {res.isLoading ? <Spinner /> : res.isError ? <ErrorNote error={res.error} /> : res.data.slides.length === 0 ? <p className="body text-muted">Nothing would play at this time from this playlist.</p> : (
          <>
            <p className="caption text-faint">Loop length {Math.floor(res.data.totalSec / 60)}:{String(res.data.totalSec % 60).padStart(2, '0')}</p>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {res.data.slides.map((s: any, i: number) => (
                <figure key={i} className="m-0 flex shrink-0 flex-col gap-1" style={{ width: 160 }}>
                  <Thumb asset={s.posterUrl ? { previewUrl: s.posterUrl } : null} className="rounded-md border border-line" />
                  <figcaption className="caption truncate"><span className="font-semibold">{s.title}</span> <span className="text-faint">{s.durationSec}s</span></figcaption>
                </figure>
              ))}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
