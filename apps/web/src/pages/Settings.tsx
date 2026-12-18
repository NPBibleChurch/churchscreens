import * as React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Badge, Banner, Button, Card, SegmentedControl, Select, Switch, TextField } from '../ds';
import { bytes, Dialog, Empty, ErrorNote, IconButton, PageHeader, Spinner, useConfirm, useToast } from '../ui';
import { api, errMsg, oapi } from '../lib/api';
import { PlanningCenterTab } from './PlanningCenter';
import { BackupTab, GoogleTab, SubmissionsTab, WebhooksTab } from './Integrations';
import { applyTheme, useOrgQuery, useSession, useTheme } from '../lib/session';

type Item = { id: string; label: string; admin?: boolean };
/** The settings menu: grouped so every section is one click away. */
const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Church', items: [{ id: 'general', label: 'General' }, { id: 'locations', label: 'Locations', admin: true }] },
  { title: 'People and access', items: [{ id: 'members', label: 'Members', admin: true }, { id: 'google', label: 'Sign-in', admin: true }, { id: 'tokens', label: 'API tokens', admin: true }] },
  { title: 'Connections', items: [{ id: 'planning-center', label: 'Planning Center', admin: true }, { id: 'webhooks', label: 'Webhooks and Slack', admin: true }, { id: 'submissions', label: 'Submission link', admin: true }] },
  { title: 'Data', items: [{ id: 'storage', label: 'Storage' }, { id: 'backup', label: 'Backup', admin: true }, { id: 'audit', label: 'Audit log', admin: true }] },
];

function useNarrow() {
  const mq = '(max-width: 767px)';
  const [n, setN] = React.useState(() => window.matchMedia(mq).matches);
  React.useEffect(() => { const m = window.matchMedia(mq); const h = () => setN(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []);
  return n;
}

/** What is switched on, shown beside a menu entry so you do not have to open it to find out. */
function useStatus(admin: boolean): Record<string, { text: string; on: boolean } | undefined> {
  const org = useOrgQuery<any>(['org'], '/org', { enabled: admin });
  const google = useOrgQuery<any>(['google'], '/google', { enabled: admin });
  const hooks = useOrgQuery<any>(['webhooks'], '/webhooks', { enabled: admin });
  const sub = useOrgQuery<any>(['submissions'], '/submissions', { enabled: admin });
  const out: Record<string, { text: string; on: boolean } | undefined> = {};
  if (google.data) out.google = google.data.enabled ? { text: google.data.required ? 'Required' : 'On', on: true } : undefined;
  if (org.data) out['planning-center'] = org.data.settings?.pco?.connected ? { text: 'Connected', on: true } : undefined;
  if (hooks.data) { const n = hooks.data.items.filter((h: any) => h.enabled).length; out.webhooks = n ? { text: String(n), on: true } : undefined; }
  if (sub.data) out.submissions = { text: sub.data.enabled ? 'On' : 'Off', on: !!sub.data.enabled };
  return out;
}

export function SettingsPage() {
  const loc = useLocation();
  const nav = useNavigate();
  const { can } = useSession();
  const narrow = useNarrow();
  const admin = can('admin');
  const segRaw = loc.pathname.split('/')[2] || '';
  const status = useStatus(admin);
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => !i.admin || admin) })).filter((g) => g.items.length);
  // On a wide screen /settings is General. On a phone it is the menu, and each section opens on its own.
  const seg = segRaw || (narrow ? '' : 'general');
  const go = (id: string) => nav(id === 'general' && !narrow ? '/settings' : `/settings/${id}`);
  const current = groups.flatMap((g) => g.items).find((i) => i.id === seg);

  const menu = (
    <nav aria-label="Settings sections" className="flex flex-col">
      {groups.map((g) => (
        <div key={g.title} className="flex flex-col">
          <div className="caption font-semibold uppercase text-faint" style={{ padding: '18px 12px 6px', letterSpacing: '.04em' }}>{g.title}</div>
          {g.items.map((i) => {
            const on = i.id === seg; const st = status[i.id];
            return (
              <button key={i.id} type="button" aria-current={on ? 'page' : undefined} onClick={() => go(i.id)}
                className="body flex items-center justify-between gap-2 text-left" style={{ padding: '8px 12px', borderRadius: 8, margin: '1px 0', background: on ? 'var(--surface-raised)' : 'transparent', border: `1px solid ${on ? 'var(--line)' : 'transparent'}`, color: on ? 'var(--ink)' : 'var(--ink-muted)', fontWeight: on ? 600 : 400 }}>
                <span>{i.label}</span>
                {st && <Badge tone={st.on ? 'live' : 'neutral'}>{st.text}</Badge>}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const body = (
    <>
      {seg === 'general' && <General />}
      {seg === 'locations' && admin && <Locations />}
      {seg === 'members' && admin && <Members />}
      {seg === 'tokens' && admin && <Tokens />}
      {seg === 'storage' && <Storage />}
      {seg === 'planning-center' && admin && <PlanningCenterTab />}
      {seg === 'google' && admin && <GoogleTab />}
      {seg === 'submissions' && admin && <SubmissionsTab />}
      {seg === 'webhooks' && admin && <WebhooksTab />}
      {seg === 'backup' && admin && <BackupTab />}
      {seg === 'audit' && admin && <Audit />}
    </>
  );

  if (narrow) {
    if (!current) return (<><PageHeader title="Settings" sub="Your church, its people and how its screens are run." />{menu}</>);
    return (
      <>
        <button type="button" className="body flex items-center gap-1 self-start font-semibold text-pine-ink" onClick={() => nav('/settings')}>‹ Settings</button>
        <PageHeader title={current.label} />
        {body}
      </>
    );
  }
  return (
    <>
      <PageHeader title="Settings" sub="Your church, its people and how its screens are run." />
      <div className="grid items-start gap-8" style={{ gridTemplateColumns: '220px minmax(0, 1fr)' }}>
        <div className="sticky top-4">{menu}</div>
        <div className="flex min-w-0 flex-col gap-6">{body}</div>
      </div>
    </>
  );
}

const TZS = ['America/New_York', 'America/Indiana/Indianapolis', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Berlin', 'Australia/Sydney'];

function General() {
  const q = useOrgQuery<any>(['org'], '/org');
  const playlists = useOrgQuery<any[]>(['playlists'], '/playlists');
  const { can, reloadMe } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => { if (q.data) setF({ name: q.data.name, timezone: q.data.timezone, dur: String(q.data.settings.defaultSlideDurationSec ?? 10), arch: String(q.data.settings.archiveAfterDays ?? 0), max: String(q.data.settings.maxUploadMb ?? 2048), pl: q.data.settings.defaultPlaylistId ?? '' }); }, [q.data]);
  if (q.isLoading || !f) return <Spinner />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const admin = can('admin');
  const tzs = TZS.includes(f.timezone) ? TZS : [f.timezone, ...TZS];
  const save = async () => {
    setErr('');
    try {
      await oapi.patch('/org', { name: f.name, timezone: f.timezone, settings: { defaultSlideDurationSec: Number(f.dur), archiveAfterDays: Number(f.arch), maxUploadMb: Number(f.max), defaultPlaylistId: f.pl || null } });
      toast('Settings saved.'); await qc.invalidateQueries({ queryKey: ['o'] }); await reloadMe();
    } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <div className="max-w-2xl">
      <Card title="Church">
        <div className="flex flex-col gap-4">
          {err && <Banner tone="offline">{err}</Banner>}
          <TextField label="Church name" value={f.name} disabled={!admin} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Select label="Time zone" hint="Schedules and run windows use this time zone." value={f.timezone} disabled={!admin} onChange={(e) => setF({ ...f, timezone: e.target.value })} options={tzs} />
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <TextField label="Default seconds per slide" type="number" min={1} max={600} value={f.dur} disabled={!admin} onChange={(e) => setF({ ...f, dur: e.target.value })} />
            <TextField label="Auto-archive after (days)" type="number" min={0} hint="0 keeps expired slides in place." value={f.arch} disabled={!admin} onChange={(e) => setF({ ...f, arch: e.target.value })} />
            <TextField label="Max upload (MB)" type="number" min={1} value={f.max} disabled={!admin} onChange={(e) => setF({ ...f, max: e.target.value })} />
          </div>
          <Select label="Default playlist" hint="Plays in gaps when a screen has none of its own." value={f.pl} disabled={!admin} onChange={(e) => setF({ ...f, pl: e.target.value })} options={[{ value: '', label: 'None (black)' }, ...(playlists.data ?? []).map((p) => ({ value: p.id, label: p.name }))]} />
          {admin && <div><Button variant="primary" onClick={save}>Save settings</Button></div>}
        </div>
      </Card>
      {admin && <DigestCard org={q.data} />}
      {admin && <AiCard />}
    </div>
  );
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hourLabel = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;

function DigestCard({ org }: { org: any }) {
  const qc = useQueryClient(); const toast = useToast();
  const [d, setD] = React.useState(org.settings.digest);
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState(false);
  const save = async (next: typeof d) => {
    setErr(''); setD(next);
    try { await oapi.patch('/org', { settings: { digest: { enabled: next.enabled, day: next.day, hour: next.hour } } }); await qc.invalidateQueries({ queryKey: ['o'] }); toast(next.enabled ? 'Weekly digest saved.' : 'Weekly digest is off.'); }
    catch (e) { setErr(errMsg(e)); }
  };
  const test = async () => { setBusy(true); setErr(''); try { const r = await oapi.post<any>('/digest/test', {}); toast(`Sent a sample to ${r.to}.`); } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); } };
  return (
    <Card title="Weekly digest" style={{ marginTop: 24 }}>
      <div className="flex flex-col gap-4">
        {err && <Banner tone="offline">{err}</Banner>}
        <Switch label="Email a weekly digest" description="A short summary for owners and admins: what is waiting for approval, what ends or starts this week, and any screens that went offline." checked={d.enabled} onChange={(v) => save({ ...d, enabled: v })} />
        <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <Select label="Day" value={String(d.day)} disabled={!d.enabled} onChange={(e) => save({ ...d, day: Number(e.target.value) })} options={DAYS.map((n, i) => ({ value: String(i), label: n }))} />
          <Select label="Time" hint={`In ${org.timezone}.`} value={String(d.hour)} disabled={!d.enabled} onChange={(e) => save({ ...d, hour: Number(e.target.value) })} options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: hourLabel(h) }))} />
        </div>
        <div><Button onClick={test} disabled={busy}>{busy ? 'Sending…' : 'Send me a sample'}</Button></div>
      </div>
    </Card>
  );
}

const PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic (Claude)', model: 'claude-sonnet-5-5', hint: 'Needs an API key from console.anthropic.com.' },
  { id: 'openai', label: 'OpenAI', model: 'gpt-4o-mini', hint: 'Needs an API key from platform.openai.com.' },
  { id: 'google', label: 'Google (Gemini)', model: 'gemini-2.0-flash', hint: 'Needs an API key from aistudio.google.com.' },
  { id: 'compatible', label: 'Other (OpenAI-compatible)', model: '', hint: 'OpenRouter, Groq, Mistral, Ollama, LM Studio, or any service with an OpenAI-style API.' },
] as const;

function AiCard() {
  const q = useOrgQuery<any>(['ai'], '/ai');
  const qc = useQueryClient(); const toast = useToast(); const [confirm, confirmNode] = useConfirm();
  const [f, setF] = React.useState<any>(null);
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState('');
  React.useEffect(() => { if (q.data) setF({ provider: q.data.provider ?? 'anthropic', model: q.data.model || (q.data.provider ? '' : PROVIDERS[0].model), baseUrl: q.data.baseUrl ?? '', apiKey: '' }); }, [q.data]);
  if (!f) return null;
  const p = PROVIDERS.find((x) => x.id === f.provider)!;
  const saved = q.data;
  const save = async () => {
    setErr(''); setBusy('save');
    try { await oapi.put('/ai', { provider: f.provider, model: f.model, baseUrl: f.provider === 'compatible' || f.baseUrl ? f.baseUrl || null : null, apiKey: f.apiKey || undefined }); await qc.invalidateQueries({ queryKey: ['o'] }); toast('AI assist saved.'); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(''); }
  };
  const test = async () => { setErr(''); setBusy('test'); try { await oapi.post('/ai/test', {}); toast('Connected. The model answered.'); } catch (e) { setErr(errMsg(e)); } finally { setBusy(''); } };
  const remove = async () => {
    if (!(await confirm('Turn off AI assist?', 'This removes the saved API key. Suggestions will stop appearing in the slide editor.', 'Turn off'))) return;
    try { await oapi.del('/ai'); await qc.invalidateQueries({ queryKey: ['o'] }); toast('AI assist is off.'); } catch (e) { setErr(errMsg(e)); }
  };
  return (
    <Card title="AI assist" style={{ marginTop: 24 }}>
      <div className="flex flex-col gap-4">
        <p className="body text-muted">Optional. When a provider is set, the slide editor reads a flyer you pick and suggests a title, subtitle, tags and an end date. You review and edit everything before saving. The image is sent to your provider and to no one else. Bring your own key; usage is billed by the provider.</p>
        {err && <Banner tone="offline">{err}</Banner>}
        <Select label="Provider" hint={p.hint} value={f.provider} onChange={(e) => { const np = PROVIDERS.find((x) => x.id === e.target.value)!; setF({ ...f, provider: np.id, model: np.model || '' }); }} options={PROVIDERS.map((x) => ({ value: x.id, label: x.label }))} />
        <TextField label="Model" hint="Pick one that can read images." value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} />
        {(f.provider === 'compatible' || f.baseUrl) && <TextField label="Base URL" hint="For example https://openrouter.ai/api/v1 or http://localhost:11434/v1" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} />}
        <TextField label="API key" type="password" autoComplete="off" value={f.apiKey} placeholder={saved.hasKey ? `Saved ${saved.keyHint}. Leave blank to keep it.` : f.provider === 'compatible' ? 'Optional for local models' : ''} hint="Stored encrypted. It is never shown again." onChange={(e) => setF({ ...f, apiKey: e.target.value })} />
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={save} disabled={!!busy || !f.model}>{busy === 'save' ? 'Saving…' : 'Save AI settings'}</Button>
          <Button onClick={test} disabled={!!busy || !saved.configured}>{busy === 'test' ? 'Testing…' : 'Test connection'}</Button>
          {(saved.hasKey || saved.provider) && <Button variant="danger" onClick={remove}>Turn off</Button>}
        </div>
      </div>
      {confirmNode}
    </Card>
  );
}

function Locations() {
  const q = useOrgQuery<any[]>(['locations'], '/locations');
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  const run = async (fn: () => Promise<any>, ok: string) => { try { await fn(); toast(ok); await qc.invalidateQueries({ queryKey: ['o'] }); } catch (e) { toast(errMsg(e), 'offline'); } };
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <p className="body text-muted">Locations group screens by campus or building, and can limit what a member can see.</p>
      <Card title="Locations" flush>
        {q.isLoading ? <Spinner /> : (q.data ?? []).length === 0 ? <p className="body px-5 py-4 text-muted">No locations. A single-site church doesn’t need any.</p> : (
          <div className="cs-list">{q.data!.map((l) => <div key={l.id} className="flex items-center justify-between px-5 py-2.5"><span className="body-strong">{l.name}</span><IconButton name="trash" label={`Delete ${l.name}`} danger onClick={() => run(() => oapi.del(`/locations/${l.id}`), 'Location deleted.')} /></div>)}</div>
        )}
      </Card>
      <div className="flex items-end gap-2"><div className="grow"><TextField label="New location" value={name} onChange={(e) => setName(e.target.value)} placeholder="North campus" /></div><Button variant="primary" disabled={!name.trim()} onClick={() => run(() => oapi.post('/locations', { name }).then(() => setName('')), 'Location added.')}>Add</Button></div>
    </div>
  );
}

const ROLES = [{ value: 'viewer', label: 'Viewer' }, { value: 'editor', label: 'Editor' }, { value: 'admin', label: 'Admin' }, { value: 'owner', label: 'Owner' }];
function Members() {
  const q = useOrgQuery<any>(['members'], '/members');
  const { me, role } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [confirm, node] = useConfirm();
  const [inv, setInv] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [irole, setIrole] = React.useState('editor');
  const [link, setLink] = React.useState('');
  const [err, setErr] = React.useState('');
  const run = async (fn: () => Promise<any>, ok: string) => { try { await fn(); toast(ok); await qc.invalidateQueries({ queryKey: ['o'] }); } catch (e) { toast(errMsg(e), 'offline'); } };
  const send = async () => { setErr(''); try { const r = await oapi.post('/members/invitations', { email, role: irole }); setLink(r.link ?? ''); toast(`Invitation sent to ${email}.`); setEmail(''); await qc.invalidateQueries({ queryKey: ['o'] }); if (!r.link) setInv(false); } catch (e) { setErr(errMsg(e)); } };
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="body text-muted">Owners and admins manage everything. Editors submit slides for approval. Viewers can look.</p><Button variant="primary" icon="plus" onClick={() => { setInv(true); setLink(''); }}>Invite someone</Button></div>
      <Card title="People" flush>
        {q.isLoading ? <Spinner /> : q.isError ? <div className="p-5"><ErrorNote error={q.error} /></div> : (
          <div className="overflow-x-auto">          <table className="cs-table" style={{ minWidth: 560 }}>
            <thead><tr><th>Name</th><th>Role</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {q.data.members.map((m: any) => (
                <tr key={m.userId}>
                  <td><div className="body-strong">{m.name}</div><div className="caption text-faint">{m.email}</div></td>
                  <td style={{ width: 150 }}><select aria-label={`Role for ${m.name}`} className="body rounded-md border border-line-strong bg-surface px-2 py-1" value={m.role} disabled={m.userId === me.user!.id || (m.role === 'owner' && role !== 'owner')} onChange={(e) => run(() => oapi.patch(`/members/${m.userId}`, { role: e.target.value }), 'Role updated.')}>{ROLES.filter((r) => r.value !== 'owner' || role === 'owner').map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select></td>
                  <td className="caption text-muted">{m.lastLoginAt ? DateTime.fromISO(m.lastLoginAt).toRelative() : 'Never'}</td>
                  <td className="text-right">{m.userId !== me.user!.id && <IconButton name="trash" label={`Remove ${m.name}`} danger onClick={async () => { if (await confirm(`Remove ${m.name}?`, 'They lose access immediately. Their slides stay.', 'Remove')) run(() => oapi.del(`/members/${m.userId}`), 'Member removed.'); }} />}</td>
                </tr>
              ))}
              {q.data.invitations.map((i: any) => (
                <tr key={i.id}><td><div className="body-strong">{i.email}</div><div className="caption text-faint">Invitation pending</div></td><td><Badge tone="pending">{i.role}</Badge></td><td className="caption text-muted">Expires {DateTime.fromISO(i.expiresAt).toRelative()}</td><td className="text-right"><Button size="sm" variant="ghost" onClick={() => run(() => oapi.del(`/members/invitations/${i.id}`), 'Invitation canceled.')}>Cancel</Button></td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </Card>
      {inv && (
        <Dialog open onClose={() => setInv(false)} title="Invite someone" footer={<><Button onClick={() => setInv(false)}>{link ? 'Done' : 'Cancel'}</Button>{!link && <Button variant="primary" disabled={!email} onClick={send}>Send invitation</Button>}</>}>
          {err && <Banner tone="offline">{err}</Banner>}
          {link ? <Banner tone="live" title="Invitation created">No mail server is configured, so share this link yourself: <code className="mono break-all">{link}</code></Banner> : <>
            <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Select label="Role" value={irole} onChange={(e) => setIrole(e.target.value)} options={ROLES.filter((r) => r.value !== 'owner' || role === 'owner')} /></>}
        </Dialog>
      )}
      {node}
    </div>
  );
}

function Tokens() {
  const q = useOrgQuery<any[]>(['tokens'], '/tokens');
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = React.useState('');
  const [trole, setTrole] = React.useState('editor');
  const [made, setMade] = React.useState<any>(null);
  const run = async (fn: () => Promise<any>, ok: string) => { try { const r = await fn(); toast(ok); await qc.invalidateQueries({ queryKey: ['o'] }); return r; } catch (e) { toast(errMsg(e), 'offline'); } };
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <p className="body text-muted">API tokens let scripts and other tools use this church’s REST API. The interactive docs live at <a className="font-semibold text-pine-ink underline" href="/api/docs" target="_blank" rel="noreferrer">/api/docs</a>.</p>
      {made && <Banner tone="live" title="Copy your token now. It won’t be shown again."><code className="mono break-all select-all">{made.token}</code></Banner>}
      <Card title="Tokens" flush>
        {q.isLoading ? <Spinner /> : (q.data ?? []).length === 0 ? <p className="body px-5 py-4 text-muted">No tokens yet.</p> : (
          <div className="cs-list">{q.data!.map((t) => <div key={t.id} className="flex items-center justify-between gap-3 px-5 py-3"><div className="flex flex-col"><span className="body-strong">{t.name} <Badge>{t.role}</Badge></span><span className="caption mono text-faint">{t.prefix}… · {t.lastUsedAt ? `used ${DateTime.fromISO(t.lastUsedAt).toRelative()}` : 'never used'}</span></div><Button size="sm" variant="danger" onClick={() => run(() => oapi.del(`/tokens/${t.id}`), 'Token revoked.')}>Revoke</Button></div>)}</div>
        )}
      </Card>
      <div className="flex flex-wrap items-end gap-2"><div className="grow"><TextField label="Token name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Weekly slide sync" /></div><div style={{ width: 140 }}><Select label="Access" value={trole} onChange={(e) => setTrole(e.target.value)} options={ROLES.filter((r) => r.value !== 'owner')} /></div><Button variant="primary" disabled={!name.trim()} onClick={async () => { const r = await run(() => oapi.post('/tokens', { name, role: trole }), 'Token created.'); if (r) { setMade(r); setName(''); } }}>Create token</Button></div>
    </div>
  );
}

function Storage() {
  const q = useOrgQuery<any>(['storage'], '/storage');
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const d = q.data;
  return (
    <div className="grid max-w-3xl gap-6" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
      <Card title="Used">
        <div className="flex flex-col gap-2"><span className="heading-1">{bytes(d.usedBytes)}</span>{d.quotaBytes && <><div className="h-2 overflow-hidden rounded-full bg-sunk"><div className="h-full bg-pine" style={{ width: `${Math.min(100, (d.usedBytes / d.quotaBytes) * 100)}%` }} /></div><span className="caption text-faint">of {bytes(d.quotaBytes)}</span></>}<span className="caption text-faint">Storage: {d.driver === 's3' ? 'S3-compatible bucket' : 'local disk'}</span></div>
      </Card>
      <Card title="By kind">
        <dl className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: '1fr auto' }}>
          {Object.entries(d.byKind ?? {}).map(([k, v]) => (<React.Fragment key={k}><dt className="body text-muted" style={{ textTransform: 'capitalize' }}>{k}</dt><dd className="body-strong m-0">{bytes(v as number)}</dd></React.Fragment>))}
        </dl>
      </Card>
      <Card title="Library">
        <dl className="grid gap-x-3 gap-y-1" style={{ gridTemplateColumns: '1fr auto' }}>
          {Object.entries(d.assetCounts ?? {}).map(([k, v]) => (<React.Fragment key={k}><dt className="body text-muted" style={{ textTransform: 'capitalize' }}>{k}s</dt><dd className="body-strong m-0">{String(v)}</dd></React.Fragment>))}
        </dl>
      </Card>
    </div>
  );
}

function Audit() {
  const { org } = useSession();
  const q = useOrgQuery<any[]>(['audit'], '/audit?limit=100');
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorNote error={q.error} />;
  if (!q.data!.length) return <Empty icon="clock" title="Nothing recorded yet">Changes to slides, screens and people show up here.</Empty>;
  return (
    <Card title="Recent activity" flush>
      <div className="overflow-x-auto">
        <table className="cs-table cs-audit">
          <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>
            {q.data!.map((a) => (
              <tr key={a.id}>
                <td className="mono whitespace-nowrap text-muted" style={{ fontSize: 12 }}>{DateTime.fromISO(a.at).setZone(org!.timezone).toFormat('LLL d, h:mm a')}</td>
                <td className="body-strong">{a.actor?.name ?? 'System'}</td>
                <td><span className="mono" style={{ fontSize: 12 }}>{a.action}</span>{a.entity?.name && <span className="text-muted"> · {a.entity.name}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
