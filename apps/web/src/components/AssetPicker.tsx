import * as React from 'react';
import { Button, TextField } from '../ds';
import { Dialog, Empty, Spinner, Thumb, useDebounced, useToast } from '../ui';
import { useOrgQuery } from '../lib/session';
import { errMsg, tusUpload } from '../lib/api';
import { useQueryClient } from '@tanstack/react-query';

export function AssetPicker({ open, onClose, onPick, types }: { open: boolean; onClose: () => void; onPick: (asset: any) => void; types?: string[] }) {
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q);
  const res = useOrgQuery<any>(['assets', 'picker', dq], `/assets?limit=60${dq ? `&q=${encodeURIComponent(dq)}` : ''}`, { enabled: open });
  const toast = useToast();
  const qc = useQueryClient();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = React.useState<number | null>(null);
  const items = (res.data?.items ?? []).filter((a: any) => !types || types.includes(a.type));
  const upload = async (f: File) => {
    try { setUploading(0); const r = await tusUpload(f, setUploading); toast(`Uploaded ${f.name}. Processing…`); await qc.invalidateQueries({ queryKey: ['o'] }); void r; } catch (e) { toast(errMsg(e), 'offline'); } finally { setUploading(null); }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Choose a graphic" wide
      footer={<><input ref={fileRef} type="file" accept="image/*,video/*,.psd" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} /><Button icon="upload" disabled={uploading !== null} onClick={() => fileRef.current?.click()}>{uploading !== null ? `Uploading ${Math.round(uploading * 100)}%` : 'Upload new'}</Button><Button onClick={onClose}>Cancel</Button></>}>
      <TextField label="Search" type="search" placeholder="Name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
      {res.isLoading ? <Spinner /> : items.length === 0 ? <Empty icon="media" title="Nothing here yet">Upload an image or video to use it on a slide.</Empty> : (
        <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
          {items.map((a: any) => (
            <button key={a.id} type="button" disabled={a.status !== 'ready'} onClick={() => { onPick(a); onClose(); }} className="group flex flex-col gap-1.5 rounded-md text-left disabled:opacity-50">
              <Thumb asset={a} className="rounded-md ring-offset-2 group-hover:ring-2 group-focus-visible:ring-2" style={{ ['--tw-ring-color' as any]: 'var(--pine)' }} />
              <span className="caption truncate">{a.name}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
