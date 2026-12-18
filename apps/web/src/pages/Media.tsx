import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, Button, SegmentedControl, Select, TextField } from '../ds';
import { bytes, Dialog, Empty, ErrorNote, Ico, PageHeader, Spinner, Thumb, useConfirm, useDebounced, useToast } from '../ui';
import { errMsg, oapi, tusUpload } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';

type Up = { id: number; name: string; frac: number; error?: string };

export function MediaPage() {
  const [sp] = useSearchParams();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [type, setType] = React.useState('');
  const [tag, setTag] = React.useState('');
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q);
  const [uploads, setUploads] = React.useState<Up[]>([]);
  const [drag, setDrag] = React.useState(false);
  const [adding, setAdding] = React.useState(false);
  const [open, setOpen] = React.useState<any>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const qs = `/assets?limit=200${type ? `&type=${type}` : ''}${tag ? `&tag=${encodeURIComponent(tag)}` : ''}${dq ? `&q=${encodeURIComponent(dq)}` : ''}`;
  const res = useOrgQuery<any>(['assets', type, tag, dq], qs);
  const processing = (res.data?.items ?? []).some((a: any) => a.status === 'processing');
  // Poll while anything is processing so progress shows up even without a live socket.
  useOrgQuery(['assets-poll'], '/assets?limit=1', { enabled: false });
  React.useEffect(() => { if (!processing) return; const t = setInterval(() => qc.invalidateQueries({ queryKey: ['o'] }), 2500); return () => clearInterval(t); }, [processing, qc]);
  React.useEffect(() => { if (sp.get('upload')) fileRef.current?.click(); }, [sp]);

  const upload = async (files: File[]) => {
    for (const f of files) {
      const id = Date.now() + Math.random();
      setUploads((u) => [...u, { id, name: f.name, frac: 0 }]);
      try {
        await tusUpload(f, (frac) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, frac } : x))));
        setUploads((u) => u.filter((x) => x.id !== id));
        qc.invalidateQueries({ queryKey: ['o'] });
      } catch (e) { setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: errMsg(e) } : x))); }
    }
  };
  const onDrop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); if (can('editor')) upload([...e.dataTransfer.files]); };
  return (
    <div onDragOver={(e) => { e.preventDefault(); if (can('editor')) setDrag(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={onDrop} className="flex flex-col gap-6">
      <PageHeader title="Media" sub="Images, videos, web pages and livestreams. Drop files anywhere to upload."
        actions={can('editor') && <>
          <input ref={fileRef} type="file" multiple accept="image/*,video/*,.psd" hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = ''; }} />
          <Button icon="plus" onClick={() => setAdding(true)}>Add web page or stream</Button>
          <Button variant="primary" icon="upload" onClick={() => fileRef.current?.click()}>Upload</Button></>} />
      {drag && <div className="rounded-lg border-2 border-dashed border-pine bg-pine-soft p-8 text-center body-strong text-pine-ink" role="status">Drop to upload</div>}
      {uploads.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4" aria-label="Uploads">
          {uploads.map((u) => (
            <div key={u.id} className="flex items-center gap-3">
              <span className="body-strong min-w-0 grow truncate">{u.name}</span>
              {u.error ? <><span className="caption text-offline-ink">{u.error}</span><Button size="sm" variant="ghost" onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))}>Dismiss</Button></> :
                <div className="h-2 w-40 overflow-hidden rounded-full bg-sunk" role="progressbar" aria-valuenow={Math.round(u.frac * 100)} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-pine" style={{ width: `${u.frac * 100}%`, transition: 'width .2s' }} /></div>}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <SegmentedControl label="Type" options={[{ value: '', label: 'All' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' }, { value: 'url', label: 'Web pages' }, { value: 'stream', label: 'Streams' }]} value={type} onChange={setType} />
        <div style={{ width: 180 }}><Select label="Tag" value={tag} onChange={(e) => setTag(e.target.value)} options={[{ value: '', label: 'Any tag' }, ...(res.data?.tags ?? []).map((t: string) => ({ value: t, label: t }))]} /></div>
        <div className="grow" style={{ maxWidth: 280 }}><TextField label="Search" type="search" placeholder="File name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {res.isLoading ? <Spinner /> : res.isError ? <ErrorNote error={res.error} /> : res.data.items.length === 0 ? (
        <Empty icon="media" title={type || tag || dq ? 'Nothing matches' : 'Your library is empty'} action={can('editor') && !type && !tag && !dq ? <Button variant="primary" icon="upload" onClick={() => fileRef.current?.click()}>Upload your first graphic</Button> : undefined}>
          {type || tag || dq ? 'Try clearing the filters.' : 'Upload 1920×1080 images or short videos. Everything is checked and optimized for your screens.'}
        </Empty>
      ) : (
        <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
          {res.data.items.map((a: any) => (
            <button key={a.id} type="button" onClick={() => setOpen(a)} className="flex flex-col gap-2 rounded-lg text-left">
              <Thumb asset={a} className="rounded-lg border border-line" />
              <div className="flex items-start justify-between gap-2 px-0.5">
                <div className="min-w-0"><span className="body-strong block truncate">{a.name}</span><span className="caption text-faint">{a.type === 'image' ? `${a.meta?.width ?? '?'}×${a.meta?.height ?? '?'}` : a.type} · {bytes(a.storedBytes)}</span></div>
                {a.status === 'processing' ? <Badge tone="pending">{a.error ? 'Retrying' : `${Math.round((a.progress ?? 0) * 100)}%`}</Badge> : a.status === 'failed' ? <Badge tone="offline">Failed</Badge> : a.slideCount ? <Badge>{a.slideCount} slide{a.slideCount > 1 ? 's' : ''}</Badge> : null}
              </div>
            </button>
          ))}
        </div>
      )}
      {adding && <AddSource onClose={() => setAdding(false)} onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['o'] }); toast('Added to the library.'); }} />}
      {open && <AssetDialog asset={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function AddSource({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [type, setType] = React.useState<'url' | 'stream'>('url');
  const [name, setName] = React.useState('');
  const [url, setUrl] = React.useState('');
  const [refresh, setRefresh] = React.useState('300');
  const [err, setErr] = React.useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await oapi.post('/assets', { type, name, url, ...(type === 'url' ? { refreshEverySec: Number(refresh) } : {}) }); onDone(); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Dialog open onClose={onClose} title="Add a web page or stream" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={submit as any}>Add</Button></>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {err && <Banner tone="offline">{err}</Banner>}
        <SegmentedControl label="Kind" options={[{ value: 'url', label: 'Web page (snapshot)' }, { value: 'stream', label: 'Livestream (HLS)' }]} value={type} onChange={(v) => setType(v as any)} />
        <TextField label="Name" required value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'url' ? 'Weather board' : 'Sanctuary camera'} />
        <TextField label={type === 'url' ? 'Web address' : 'Stream address'} type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder={type === 'url' ? 'https://example.com/board' : 'https://example.com/live/index.m3u8'} hint={type === 'url' ? 'The server takes a snapshot of this page on a schedule. Pages that need a sign-in can’t be captured.' : 'A stream preempts the schedule while it is live.'} />
        {type === 'url' && <Select label="Refresh snapshot" value={refresh} onChange={(e) => setRefresh(e.target.value)} options={[{ value: '60', label: 'Every minute' }, { value: '300', label: 'Every 5 minutes' }, { value: '900', label: 'Every 15 minutes' }, { value: '3600', label: 'Every hour' }]} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}

const KIND_LABEL: Record<string, string> = { original: 'Original upload', playback: 'Playback', poster: 'Thumbnail', snapshot: 'Snapshot' };
function Renditions({ asset }: { asset: any }) {
  const { data } = useQuery({ queryKey: ['o', 'asset-renditions', asset.id, asset.status], queryFn: () => oapi.get<any[]>(`/assets/${asset.id}/renditions`) });
  if (!data?.length) return null;
  const base = String(asset.name).replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'file';
  const ext = (r: any) => (r.kind === 'original' && asset.source?.filename?.includes('.') ? asset.source.filename.split('.').pop() : ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'image/webp': 'webp' } as Record<string, string>)[r.mime] ?? 'bin');
  const name = (r: any) => r.kind === 'original' && asset.source?.filename ? asset.source.filename : `${base}-${r.kind}${r.variant ? '-' + r.variant : ''}.${ext(r)}`;
  return (
    <div>
      <div className="body-strong mb-1">Files</div>
      <ul className="m-0 grid list-none gap-1 p-0">
        {data.map((r: any) => (
          <li key={r.id} className="body flex items-center gap-2 rounded-md border border-line px-2 py-1.5">
            <span className="grow">{KIND_LABEL[r.kind] ?? r.kind}{r.variant ? ` (${r.variant})` : ''}<span className="text-faint"> · {r.width ? `${r.width} × ${r.height} · ` : ''}{bytes(r.bytes)} · {String(r.mime).split('/')[1]}</span></span>
            <a className="font-semibold underline" href={`${r.url}&dl=${encodeURIComponent(name(r))}`} download={name(r)}>Download</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AssetDialog({ asset: a0, onClose }: { asset: any; onClose: () => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, node] = useConfirm();
  const [name, setName] = React.useState(a0.name);
  const [tags, setTags] = React.useState((a0.tags ?? []).join(', '));
  const [err, setErr] = React.useState('');
  const save = async () => {
    try { await oapi.patch(`/assets/${a0.id}`, { name, tags: tags.split(',').map((t: string) => t.trim()).filter(Boolean) }); toast('Saved.'); qc.invalidateQueries({ queryKey: ['o'] }); onClose(); } catch (e) { setErr(errMsg(e)); }
  };
  const del = async () => {
    if (!(await confirm('Delete this file?', a0.slideCount ? `It is used by ${a0.slideCount} slide${a0.slideCount > 1 ? 's' : ''}. Remove it from them first.` : 'This can’t be undone.', 'Delete'))) return;
    try { await oapi.del(`/assets/${a0.id}`); toast('Deleted.'); qc.invalidateQueries({ queryKey: ['o'] }); onClose(); } catch (e) { setErr(errMsg(e)); }
  };
  const reprocess = async () => { try { await oapi.post(`/assets/${a0.id}/reprocess`); toast('Processing again…'); qc.invalidateQueries({ queryKey: ['o'] }); onClose(); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
      <Dialog open onClose={onClose} title={a0.name} wide footer={<>{can('admin') && <Button variant="danger" onClick={del}>Delete</Button>}<span className="grow" /><Button onClick={onClose}>Close</Button>{can('editor') && <Button variant="primary" onClick={save}>Save</Button>}</>}>
        {err && <Banner tone="offline">{err}</Banner>}
        <Thumb asset={a0} className="rounded-lg border border-line" />
        {a0.status === 'failed' && <Banner tone="offline" title="Processing failed">{a0.error ?? 'This file could not be processed.'} {can('admin') && <button className="font-semibold underline" onClick={reprocess}>Try again</button>}</Banner>}
        <dl className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: '120px minmax(0, 1fr)' }}>
          {([['Type', a0.type], ['Size', a0.meta?.width ? `${a0.meta.width} × ${a0.meta.height}` : '—'], ['Stored', bytes(a0.storedBytes)], ['Original', a0.source?.filename ?? a0.source?.url ?? '—'], ['Used by', `${a0.slideCount ?? 0} slide${a0.slideCount === 1 ? '' : 's'}`]] as [string, string][]).map(([k, v]) => (
            <React.Fragment key={k}><dt className="body text-faint">{k}</dt><dd className="body-strong m-0 break-all">{v}</dd></React.Fragment>))}
        </dl>
        <Renditions asset={a0} />
        {can('editor') && <><TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} /><TextField label="Tags" hint="Comma separated." value={tags} onChange={(e) => setTags(e.target.value)} /></>}
        <span hidden><Ico name="tag" /></span>
      </Dialog>
      {node}
    </>
  );
}
