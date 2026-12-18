import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, Button, Card, Select, Switch, TextField } from '../ds';
import { Dialog, Empty, ErrorNote, Ico, PageHeader, Spinner, useConfirm, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery, useSession } from '../lib/session';
import { bytes } from '../ui';
import { UrgentBanner, UrgentDialog } from '../components/Urgent';

const RES = [{ value: '1280x720', label: '1280 × 720 (HD)' }, { value: '1920x1080', label: '1920 × 1080 (Full HD)' }, { value: '3840x2160', label: '3840 × 2160 (4K)' }];
/** What the player is sending to: older players only report `ndi`. */
const outputsLabel = (h: any): string | null => (h?.outputs ? String(h.outputs) : h?.ndi ? 'NDI' : null);
const statusTone = (s: string) => (s === 'online' ? 'live' : s === 'unpaired' ? 'pending' : 'offline');
const statusLabel = (s: string) => (s === 'online' ? 'Online' : s === 'unpaired' ? 'Not paired' : 'Offline');

export function ScreensPage() {
  const [sp, setSp] = useSearchParams();
  const { can } = useSession();
  const list = useOrgQuery<any[]>(['screens'], '/screens', { refetchInterval: 20_000 });
  const groups = useOrgQuery<any[]>(['groups'], '/screen-groups');
  const [pair, setPair] = React.useState(!!sp.get('pair'));
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [grp, setGrp] = React.useState(false);
  const [urgent, setUrgent] = React.useState(false);
  React.useEffect(() => { if (sp.get('pair')) { setPair(true); setSp({}, { replace: true }); } }, [sp, setSp]);
  // Deep link from the dashboard: /screens?open=<id> opens that screen.
  React.useEffect(() => { const id = sp.get('open'); if (id) { setOpenId(id); setSp({}, { replace: true }); } }, [sp, setSp]);
  const open = list.data?.find((s) => s.id === openId);
  return (
    <>
      <PageHeader title="Screens" sub="Each screen is a display or output that plays your schedule."
        actions={can('admin') && <><Button icon="alert" onClick={() => setUrgent(true)}>Urgent message</Button><Button onClick={() => setGrp(true)}>Groups</Button><Button variant="primary" icon="plus" onClick={() => setPair(true)}>Pair a screen</Button></>} />
      <UrgentBanner />
      <UrgentDialog open={urgent} onClose={() => setUrgent(false)} />
      {list.isLoading ? <Spinner /> : list.isError ? <ErrorNote error={list.error} /> : list.data!.length === 0 ? (
        <Empty icon="screens" title="No screens yet" action={can('admin') && <Button variant="primary" onClick={() => setPair(true)}>Pair your first screen</Button>}>
          Install a ChurchScreens player on the device that feeds your display, then enter the pairing code it shows.
        </Empty>
      ) : (
        <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
          {list.data!.map((s) => (
            <button key={s.id} type="button" onClick={() => setOpenId(s.id)} className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-5 text-left hover:border-line-strong" style={{ boxShadow: 'var(--shadow-1)' }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h2 className="heading-2 truncate">{s.name}</h2><span className="caption text-faint">{s.locationName ? `${s.locationName} · ` : ''}{s.resolution.width}×{s.resolution.height} · {s.frameRate} fps{s.audioEnabled ? ' · audio' : ''}</span></div>
                <Badge tone={statusTone(s.status) as any} dot>{statusLabel(s.status)}</Badge>
              </div>
              <dl className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: '88px minmax(0,1fr)' }}>
                <dt className="caption text-faint">Now playing</dt><dd className="body m-0 truncate">{s.nowPlaying ?? '—'}</dd>
                <dt className="caption text-faint">Playlist</dt><dd className="body m-0 truncate text-muted">{s.playlist ?? 'None scheduled'}</dd>
                <dt className="caption text-faint">Output</dt><dd className="body m-0 truncate text-muted">{outputsLabel(s.health) ?? '—'}</dd>
                <dt className="caption text-faint">Last seen</dt><dd className="body m-0 text-muted">{s.status === 'online' ? 'now' : s.lastSeenText}</dd>
              </dl>
            </button>
          ))}
        </div>
      )}
      {pair && <PairDialog groups={groups.data ?? []} onClose={() => setPair(false)} />}
      {open && <ScreenDialog key={open.id} screen={open} groups={groups.data ?? []} onClose={() => setOpenId(null)} />}
      {grp && <GroupsDialog groups={groups.data ?? []} onClose={() => setGrp(false)} />}
    </>
  );
}

function PairDialog({ groups, onClose }: { groups: any[]; onClose: () => void }) {
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [gid, setGid] = React.useState('');
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const fmt = (v: string) => { const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); return c.length > 3 ? `${c.slice(0, 3)}-${c.slice(3)}` : c; };
  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      await oapi.post('/screens/pair', { code, screen: { name: name.trim(), ...(gid ? { groupIds: [gid] } : {}) } });
      toast(`${name} is paired. It will start playing in a moment.`); await qc.invalidateQueries({ queryKey: ['o'] }); onClose();
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title="Pair a screen" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || code.replace('-', '').length < 6 || !name.trim()} onClick={submit}>Pair screen</Button></>}>
      <ol className="body m-0 flex list-decimal flex-col gap-1 pl-5 text-muted">
        <li>Open the ChurchScreens player on the device that feeds the display.</li>
        <li>Enter the six-character code it shows. Codes last 15 minutes.</li>
      </ol>
      {err && <Banner tone="offline">{err}</Banner>}
      <TextField label="Pairing code" value={code} onChange={(e) => setCode(fmt(e.target.value))} placeholder="K7Q-4MX" autoComplete="off" spellCheck={false} style={{ fontFamily: 'var(--font-mono)', letterSpacing: '0.12em', fontSize: 20 }} />
      <TextField label="Screen name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Lobby" />
      {groups.length > 0 && <Select label="Group" value={gid} onChange={(e) => setGid(e.target.value)} options={[{ value: '', label: 'No group' }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />}
    </Dialog>
  );
}

function ScreenDialog({ screen: s, groups, onClose }: { screen: any; groups: any[]; onClose: () => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, node] = useConfirm();
  const playlists = useOrgQuery<any[]>(['playlists'], '/playlists');
  const locations = useOrgQuery<any[]>(['locations'], '/locations');
  const logs = useOrgQuery<any[]>(['screen-logs', s.id], `/screens/${s.id}/logs`, { enabled: can('admin') && !!s.deviceId });
  const [f, setF] = React.useState({ name: s.name, res: `${s.resolution.width}x${s.resolution.height}`, fps: String(s.frameRate), audio: s.audioEnabled, pl: s.defaultPlaylistId ?? '', loc: s.locationId ?? '', gids: s.groupIds as string[] });
  const [err, setErr] = React.useState('');
  const admin = can('admin');
  const save = async () => {
    setErr('');
    try {
      const [w, h] = f.res.split('x').map(Number);
      await oapi.patch(`/screens/${s.id}`, { name: f.name, resolution: { width: w, height: h }, frameRate: Number(f.fps), audioEnabled: f.audio, defaultPlaylistId: f.pl || null, locationId: f.loc || null, groupIds: f.gids });
      toast('Screen saved.'); await qc.invalidateQueries({ queryKey: ['o'] }); onClose();
    } catch (e) { setErr(errMsg(e)); }
  };
  const cmd = async (command: string, label: string) => { try { await oapi.post(`/screens/${s.id}/commands`, { command }); toast(`${label} sent to ${s.name}.`); } catch (e) { toast(errMsg(e), 'offline'); } };
  const unpair = async () => { if (!(await confirm(`Unpair ${s.name}?`, 'The Mac will stop playing and show a new pairing code. The screen and its schedule stay here.', 'Unpair'))) return; try { await oapi.post(`/screens/${s.id}/revoke`); toast('Unpaired.'); await qc.invalidateQueries({ queryKey: ['o'] }); onClose(); } catch (e) { setErr(errMsg(e)); } };
  const del = async () => { if (!(await confirm(`Delete ${s.name}?`, 'Its schedules are deleted too. This can’t be undone.', 'Delete'))) return; try { await oapi.del(`/screens/${s.id}`); toast('Screen deleted.'); await qc.invalidateQueries({ queryKey: ['o'] }); onClose(); } catch (e) { setErr(errMsg(e)); } };
  const h = s.health;
  return (
    <>
      <Dialog open onClose={onClose} title={s.name} wide footer={admin ? <><Button variant="danger" onClick={del}>Delete</Button><span className="grow" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></> : <Button onClick={onClose}>Close</Button>}>
        {err && <Banner tone="offline">{err}</Banner>}
        <div className="flex flex-wrap items-center gap-3"><Badge tone={statusTone(s.status) as any} dot>{statusLabel(s.status)}</Badge><Button size="sm" icon="play" href={`/screens/${s.id}/preview`}>Preview what it shows</Button><span className="caption text-faint">{s.client ?? 'No player connected'} · last seen {s.status === 'online' ? 'now' : s.lastSeenText}</span></div>
        {s.deviceId && (
          <dl className="grid gap-x-4 gap-y-1 rounded-md bg-sunk p-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            {([['Output', outputsLabel(h) ?? '—'], ['Frame rate', h?.fps ? `${h.fps} fps` : '—'], ['Thermal', h?.thermal ?? '—'], ['Cache', s.cache ? `${bytes(s.cache.usedBytes)} used` : '—'], ['Disk free', s.cache ? bytes(s.cache.freeBytes) : '—']] as [string, string][]).map(([k, v]) => (<div key={k}><dt className="caption text-faint">{k}</dt><dd className="body-strong m-0" style={{ textTransform: 'capitalize' }}>{v}</dd></div>))}
          </dl>
        )}
        {admin ? (
          <>
            <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <TextField label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <Select label="Default playlist" hint="Plays between scheduled blocks." value={f.pl} onChange={(e) => setF({ ...f, pl: e.target.value })} options={[{ value: '', label: 'Use the org default' }, ...(playlists.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
              <Select label="Resolution" value={f.res} onChange={(e) => setF({ ...f, res: e.target.value })} options={RES} />
              <Select label="Frame rate" value={f.fps} onChange={(e) => setF({ ...f, fps: e.target.value })} options={[{ value: '30', label: '30 fps' }, { value: '60', label: '60 fps' }]} />
              {(locations.data?.length ?? 0) > 0 && <Select label="Location" value={f.loc} onChange={(e) => setF({ ...f, loc: e.target.value })} options={[{ value: '', label: 'No location' }, ...(locations.data ?? []).map((l) => ({ value: l.id, label: l.name }))]} />}
            </div>
            <Switch label="Send audio" description="Video-only by default. Turn on to include this screen’s sound in its output." checked={f.audio} onChange={(v) => setF({ ...f, audio: v })} />
            {groups.length > 0 && <fieldset className="m-0 border-0 p-0"><legend className="body-strong mb-2">Groups</legend><div className="flex flex-wrap gap-3">{groups.map((g) => <label key={g.id} className="body inline-flex items-center gap-2"><input type="checkbox" style={{ accentColor: 'var(--pine)' }} checked={f.gids.includes(g.id)} onChange={(e) => setF({ ...f, gids: e.target.checked ? [...f.gids, g.id] : f.gids.filter((x) => x !== g.id) })} />{g.name}</label>)}</div></fieldset>}
            {s.deviceId && (
              <div className="flex flex-col gap-2"><span className="body-strong">Remote controls</span>
                <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => cmd('identify', 'Identify')}>Identify (flash name)</Button><Button size="sm" onClick={() => cmd('reload', 'Reload')}>Reload content</Button><Button size="sm" onClick={() => cmd('reboot', 'Restart')}>Restart player</Button><Button size="sm" variant="danger" onClick={unpair}>Unpair</Button></div>
              </div>
            )}
            {s.deviceId && (
              <details className="rounded-md border border-line"><summary className="body-strong cursor-pointer px-4 py-2.5"><Ico name="terminal" size={16} /> <span className="ml-1">Recent device log</span></summary>
                <div className="max-h-56 overflow-auto border-t border-line bg-sunk p-3 mono" style={{ fontSize: 12, lineHeight: '18px' }}>
                  {logs.isLoading ? 'Loading…' : (logs.data ?? []).length === 0 ? 'No log lines yet.' : (logs.data ?? []).map((l: any, i: number) => <div key={i}><span className="text-faint">{new Date(l.at).toLocaleTimeString()}</span> <span className={l.level === 'error' ? 'text-offline-ink' : ''}>{l.message}</span></div>)}
                </div></details>
            )}
          </>
        ) : <p className="body text-muted">Ask an admin to change this screen’s settings.</p>}
      </Dialog>
      {node}
    </>
  );
}

function GroupsDialog({ groups, onClose }: { groups: any[]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  const [err, setErr] = React.useState('');
  const run = async (fn: () => Promise<any>, msg: string) => { setErr(''); try { await fn(); toast(msg); await qc.invalidateQueries({ queryKey: ['o'] }); } catch (e) { setErr(errMsg(e)); } };
  return (
    <Dialog open onClose={onClose} title="Screen groups" footer={<Button onClick={onClose}>Done</Button>}>
      <p className="body text-muted">Groups let one schedule drive several screens, such as every lobby display.</p>
      {err && <Banner tone="offline">{err}</Banner>}
      <div className="cs-list rounded-md border border-line">
        {groups.length === 0 && <p className="body px-4 py-3 text-muted">No groups yet.</p>}
        {groups.map((g) => (
          <div key={g.id} className="flex items-center justify-between gap-3 px-4 py-2.5"><span className="body-strong">{g.name}</span><Button size="sm" variant="danger" onClick={() => run(() => oapi.del(`/screen-groups/${g.id}`), 'Group deleted.')}>Delete</Button></div>
        ))}
      </div>
      <div className="flex items-end gap-2"><div className="grow"><TextField label="New group" value={name} onChange={(e) => setName(e.target.value)} placeholder="Lobby displays" onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) { run(() => oapi.post('/screen-groups', { name }), 'Group created.').then(() => setName('')); } }} /></div><Button variant="primary" disabled={!name.trim()} onClick={() => run(() => oapi.post('/screen-groups', { name }), 'Group created.').then(() => setName(''))}>Add</Button></div>
    </Dialog>
  );
}
