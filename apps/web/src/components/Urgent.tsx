import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Banner, Button, Select, SegmentedControl, TextField } from '../ds';
import { Dialog, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';

const TONES = [{ value: 'urgent', label: 'Urgent' }, { value: 'notice', label: 'Notice' }, { value: 'info', label: 'Please note' }];
const TONE_BG: Record<string, string> = { urgent: '#a3201a', notice: '#f2a93b', info: '#123b30' };
const TONE_FG: Record<string, string> = { urgent: '#ffffff', notice: '#14201b', info: '#ffffff' };
const DURATIONS = [{ value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }, { value: '60', label: '1 hour' }, { value: '120', label: '2 hours' }, { value: '240', label: '4 hours' }, { value: '1440', label: 'Until I clear it (up to 24 hours)' }];
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Shows what is on every screen right now, with a way to end it. Renders nothing when no message is up. */
export function UrgentBanner() {
  const { can } = useSession(); const qc = useQueryClient(); const toast = useToast();
  const q = useOrgQuery<any>(['alerts'], '/alerts', { refetchInterval: 30_000 });
  const a = q.data?.active; const [busy, setBusy] = React.useState(false);
  if (!a) return null;
  const clear = async () => { setBusy(true); try { await oapi.post(`/alerts/${a.id}/clear`); toast('Message cleared. Screens are back to normal.'); await qc.invalidateQueries({ queryKey: ['o'] }); } catch (e) { toast(errMsg(e)); } finally { setBusy(false); } };
  return (
    <Banner tone="offline" title={`Urgent message on ${a.screens ? a.screens.join(', ') : 'all screens'} until ${time(a.expiresAt)}`} action={can('admin') && <Button size="sm" disabled={busy} onClick={clear}>{busy ? 'Clearing…' : 'Clear it now'}</Button>}>
      “{a.title}”{a.detail ? ` — ${a.detail}` : ''}. Sent by {a.by}.
    </Banner>
  );
}

/** A small preview of how the message will look on a screen. */
function Preview({ title, detail, tone }: { title: string; detail: string; tone: string }) {
  const big = title.length <= 28 ? 17 : title.length <= 60 ? 14 : 11;
  return (
    <div className="flex items-center justify-center rounded-lg border border-line p-4 text-center" style={{ aspectRatio: '16 / 9', background: TONE_BG[tone], color: TONE_FG[tone] }} aria-label="Preview">
      <div className="flex flex-col items-center gap-1" style={{ maxWidth: '88%' }}>
        <span style={{ fontSize: 7, letterSpacing: 2, textTransform: 'uppercase', fontWeight: 700, background: 'rgba(255,255,255,.16)', padding: '2px 8px', borderRadius: 99 }}>{TONES.find((t) => t.value === tone)?.label}</span>
        <span style={{ fontSize: big, fontWeight: 800, lineHeight: 1.1 }}>{title || 'Your message'}</span>
        {detail && <span style={{ fontSize: 7.5, opacity: 0.92 }}>{detail}</span>}
      </div>
    </div>
  );
}

export function UrgentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient(); const toast = useToast();
  const screens = useOrgQuery<any[]>(['screens'], '/screens', { enabled: open });
  const [title, setTitle] = React.useState(''); const [detail, setDetail] = React.useState(''); const [tone, setTone] = React.useState('urgent'); const [mins, setMins] = React.useState('30');
  const [which, setWhich] = React.useState<'all' | 'some'>('all'); const [picked, setPicked] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState('');
  React.useEffect(() => { if (open) { setErr(''); setBusy(false); } }, [open]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const send = async () => {
    setErr('');
    if (!title.trim()) { setErr('Write the message first.'); return; }
    if (which === 'some' && !picked.length) { setErr('Choose at least one screen.'); return; }
    setBusy(true);
    try {
      await oapi.post('/alerts', { title: title.trim(), detail: detail.trim() || undefined, tone, minutes: Number(mins), screenIds: which === 'all' ? null : picked });
      toast('Sent. Screens will show it in a few seconds.'); setTitle(''); setDetail(''); await qc.invalidateQueries({ queryKey: ['o'] }); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const list = screens.data ?? [];
  return (
    <Dialog open={open} onClose={onClose} title="Send an urgent message" footer={<><Button onClick={onClose}>Cancel</Button><Button variant={tone === 'urgent' ? 'danger' : 'primary'} disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Show on screens now'}</Button></>}>
      <div className="flex flex-col gap-4">
        <p className="body text-muted">Takes over the screens right away and skips approval. It goes back to normal on its own when the time is up.</p>
        {err && <Banner tone="offline" title="Couldn’t send">{err}</Banner>}
        <TextField label="Message" placeholder="e.g. Service moved to 11:00" maxLength={90} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <TextField label="More detail (optional)" placeholder="e.g. Doors open at 10:30" maxLength={240} value={detail} onChange={(e) => setDetail(e.target.value)} />
        <SegmentedControl label="Look" options={TONES} value={tone} onChange={setTone} />
        <Preview title={title} detail={detail} tone={tone} />
        <Select label="How long" value={mins} onChange={(e) => setMins(e.target.value)} options={DURATIONS} />
        <SegmentedControl label="Where" options={[{ value: 'all', label: 'All screens' }, { value: 'some', label: 'Choose screens' }]} value={which} onChange={(v) => setWhich(v as any)} />
        {which === 'some' && (
          <div className="flex flex-col gap-2" role="group" aria-label="Screens">
            {list.length === 0 && <span className="caption text-muted">No screens yet.</span>}
            {list.map((s) => <label key={s.id} className="body flex items-center gap-2"><input type="checkbox" checked={picked.includes(s.id)} onChange={() => toggle(s.id)} /> {s.name}</label>)}
          </div>
        )}
      </div>
    </Dialog>
  );
}
