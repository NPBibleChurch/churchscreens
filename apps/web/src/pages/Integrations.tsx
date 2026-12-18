import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Badge, Banner, Button, Card, Select, Switch, TextField } from '../ds';
import { Dialog, ErrorNote, Spinner, useConfirm, useToast } from '../ui';
import { errMsg, oapi, orgBase } from '../lib/api';
import { useOrgQuery } from '../lib/session';

const ago = (iso: string) => { const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000); return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const copy = async (text: string, toast: (t: string) => void) => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Select the text and copy it.'); } };

// ---------------- Webhooks ----------------
type Hook = { id: string; name: string; format: 'slack' | 'json'; urlHint: string; events: string[]; enabled: boolean; signed: boolean; lastDelivery: null | { at: string; ok: boolean; status: number | null; error: string | null } };

export function WebhooksTab() {
  const q = useOrgQuery<{ events: { id: string; label: string }[]; items: Hook[] }>(['webhooks'], '/webhooks');
  const qc = useQueryClient(); const toast = useToast(); const [ask, confirmNode] = useConfirm();
  const [edit, setEdit] = React.useState<Hook | 'new' | null>(null); const [secret, setSecret] = React.useState<string | null>(null); const [busy, setBusy] = React.useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['o'] });
  const act = async (id: string, fn: () => Promise<void>) => { setBusy(id); try { await fn(); } catch (e) { toast(errMsg(e), 'offline'); } finally { setBusy(''); } };
  const test = (h: Hook) => act(h.id, async () => { const r = await oapi.post(`/webhooks/${h.id}/test`); toast(r.ok ? 'Sent. Check the other end.' : `Not delivered: ${r.error ?? 'unknown problem'}`, r.ok ? 'live' : 'offline'); await refresh(); });
  const toggle = (h: Hook) => act(h.id, async () => { await oapi.patch(`/webhooks/${h.id}`, { enabled: !h.enabled }); await refresh(); });
  const remove = async (h: Hook) => { if (await ask(`Delete “${h.name}”?`, 'It stops receiving messages right away.', 'Delete')) await act(h.id, async () => { await oapi.del(`/webhooks/${h.id}`); await refresh(); }); };
  const label = (id: string) => q.data?.events.find((e) => e.id === id)?.label ?? id;
  if (q.isLoading) return <Spinner />; if (q.isError) return <ErrorNote error={q.error} />;
  return (
    <div className="flex flex-col gap-6">
      {confirmNode}
      <Card title="Webhooks" action={<Button variant="primary" icon="plus" onClick={() => setEdit('new')}>Add a webhook</Button>}>
        <p className="body text-muted">Post to Slack, Teams, Discord, Mattermost or your own tools when something happens: a slide needs approval, a screen goes offline, an urgent message goes out. Messages never include anything private.</p>
        {q.data!.items.length === 0 && <p className="body mt-4">No webhooks yet.</p>}
        <div className="mt-4 flex flex-col gap-4">
          {q.data!.items.map((h) => (
            <div key={h.id} className="flex flex-col gap-2 rounded-lg border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="body-strong">{h.name}</span><Badge tone={h.enabled ? 'live' : 'neutral'}>{h.enabled ? 'On' : 'Paused'}</Badge><Badge>{h.format === 'slack' ? 'Slack format' : 'JSON'}</Badge>
                <span className="caption text-muted">{h.urlHint}</span>
              </div>
              <div className="caption text-muted">{h.events.map(label).join(' · ')}</div>
              <div className="caption">{h.lastDelivery ? (h.lastDelivery.ok ? <span className="text-muted">Last sent {ago(h.lastDelivery.at)}.</span> : <span style={{ color: 'var(--ember, #c8442f)' }}>Last attempt {ago(h.lastDelivery.at)} failed: {h.lastDelivery.error ?? `error ${h.lastDelivery.status}`}</span>) : <span className="text-muted">Nothing sent yet.</span>}</div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={busy === h.id} onClick={() => test(h)}>Send a test</Button>
                <Button size="sm" onClick={() => setEdit(h)}>Edit</Button>
                <Button size="sm" disabled={busy === h.id} onClick={() => toggle(h)}>{h.enabled ? 'Pause' : 'Resume'}</Button>
                <Button size="sm" variant="danger" onClick={() => remove(h)}>Delete</Button>
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card title="How to set up Slack">
        <ol className="body flex list-decimal flex-col gap-1 pl-5">
          <li>In Slack, open <b>Apps</b>, search for <b>Incoming Webhooks</b> and add it to your workspace.</li>
          <li>Choose the channel, such as #screens, and copy the <b>Webhook URL</b>.</li>
          <li>Here, choose <b>Add a webhook</b>, pick <b>Slack</b> and paste the address.</li>
          <li>Press <b>Send a test</b>. A message should appear in the channel.</li>
        </ol>
        <p className="caption mt-3 text-muted">Mattermost, Rocket.Chat and Discord (add <code>/slack</code> to the end of its webhook address) read the same format. Choose <b>Generic JSON</b> for anything else: each call is signed so your tool can check it came from here.</p>
      </Card>
      {edit && <HookDialog hook={edit === 'new' ? null : edit} events={q.data!.events} onClose={() => setEdit(null)} onSaved={async (s) => { setEdit(null); if (s) setSecret(s); await refresh(); }} />}
      <Dialog open={!!secret} onClose={() => setSecret(null)} title="Your signing secret" footer={<Button variant="primary" onClick={() => setSecret(null)}>Done</Button>}>
        <p className="body">Use this to check the <code>X-ChurchScreens-Signature</code> header on each call. It is <code>sha256=</code> and the HMAC-SHA256 of the request body. This is the only time it is shown.</p>
        <div className="mt-3 flex items-center gap-2"><code className="body break-all rounded border border-line p-2">{secret}</code><Button size="sm" onClick={() => copy(secret!, toast)}>Copy</Button></div>
      </Dialog>
    </div>
  );
}

function HookDialog({ hook, events, onClose, onSaved }: { hook: Hook | null; events: { id: string; label: string }[]; onClose: () => void; onSaved: (secret?: string) => void }) {
  const [name, setName] = React.useState(hook?.name ?? ''); const [format, setFormat] = React.useState<'slack' | 'json'>(hook?.format ?? 'slack'); const [url, setUrl] = React.useState('');
  const [sel, setSel] = React.useState<string[]>(hook?.events ?? ['slide.submitted', 'screen.offline']); const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState('');
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const save = async () => {
    setErr(''); if (!name.trim()) { setErr('Give it a name.'); return; } if (!hook && !url.trim()) { setErr('Paste the webhook address.'); return; } if (!sel.length) { setErr('Choose at least one thing to announce.'); return; }
    setBusy(true);
    try {
      if (hook) { await oapi.patch(`/webhooks/${hook.id}`, { name: name.trim(), events: sel, ...(url.trim() ? { url: url.trim() } : {}) }); onSaved(); }
      else { const r = await oapi.post('/webhooks', { name: name.trim(), format, url: url.trim(), events: sel }); onSaved(r.secret ?? undefined); }
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Dialog open onClose={onClose} title={hook ? 'Edit webhook' : 'Add a webhook'} footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}>
      <div className="flex flex-col gap-4">
        {err && <Banner tone="offline" title="Couldn’t save">{err}</Banner>}
        <TextField label="Name" placeholder="e.g. Slack #screens" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        {!hook && <Select label="Send as" value={format} onChange={(e) => setFormat(e.target.value as any)} options={[{ value: 'slack', label: 'Slack (also Mattermost, Discord /slack, Rocket.Chat)' }, { value: 'json', label: 'Generic JSON, signed' }]} />}
        <TextField label={hook ? 'New address (leave empty to keep the saved one)' : 'Webhook address'} placeholder={format === 'slack' ? 'https://hooks.slack.com/services/…' : 'https://example.com/hooks/churchscreens'} value={url} onChange={(e) => setUrl(e.target.value)} hint={hook ? `Now: ${hook.urlHint}` : 'Treat it like a password. Anyone who has it can post to that channel.'} />
        <fieldset className="flex flex-col gap-2"><legend className="body-strong mb-1">Tell me when</legend>
          {events.map((e) => <label key={e.id} className="body flex items-center gap-2"><input type="checkbox" checked={sel.includes(e.id)} onChange={() => toggle(e.id)} /> {e.label}</label>)}
        </fieldset>
      </div>
    </Dialog>
  );
}

// ---------------- Submission link ----------------
export function SubmissionsTab() {
  const q = useOrgQuery<{ enabled: boolean; url: string | null; instructions: string; requireEmail: boolean; waiting: number }>(['submissions'], '/submissions');
  const qc = useQueryClient(); const toast = useToast(); const [ask, confirmNode] = useConfirm();
  const [instr, setInstr] = React.useState<string | null>(null); const [busy, setBusy] = React.useState(false); const [qr, setQr] = React.useState('');
  const url = q.data?.url ?? null;
  React.useEffect(() => { if (url) void QRCode.toDataURL(url, { margin: 1, width: 220 }).then(setQr); else setQr(''); }, [url]);
  if (q.isLoading) return <Spinner />; if (q.isError) return <ErrorNote error={q.error} />;
  const d = q.data!; const text = instr ?? d.instructions;
  const save = async (patch: object, msg = 'Saved.') => { setBusy(true); try { await oapi.put('/submissions', { enabled: d.enabled, instructions: text, requireEmail: d.requireEmail, ...patch }); await qc.invalidateQueries({ queryKey: ['o'] }); setInstr(null); toast(msg); } catch (e) { toast(errMsg(e), 'offline'); } finally { setBusy(false); } };
  return (
    <div className="flex flex-col gap-6">
      {confirmNode}
      <Card title="Submission link">
        <p className="body text-muted">Give this link to ministry leaders, staff or volunteers. They send in a picture, with no account needed, and it waits in your approval list like any other slide. Nothing plays until you approve it.</p>
        <div className="mt-4 flex flex-col gap-4">
          <Switch label="Accept submissions" description="Turn off to close the link without losing it." checked={d.enabled} onChange={(v) => save({ enabled: v }, v ? 'Submissions are open.' : 'Submissions are closed.')} />
          {url && (
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex min-w-0 flex-1 flex-col gap-2" style={{ flexBasis: 260 }}>
                <span className="body-strong">Your link</span>
                <code className="body break-all rounded border border-line p-2">{url}</code>
                <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => copy(url, toast)}>Copy link</Button><Button size="sm" onClick={() => window.open(url, '_blank', 'noopener')}>Open it</Button>
                  <Button size="sm" disabled={busy} onClick={async () => { if (await ask('Make a new link?', 'The old link stops working right away. Anyone you gave it to will need the new one.', 'Make a new link')) await save({ newLink: true }, 'New link ready.'); }}>Make a new link</Button></div>
              </div>
              {qr && <img src={qr} alt="QR code for the submission link" width={110} height={110} className="rounded border border-line bg-white" />}
            </div>
          )}
          <TextField label="Instructions (optional)" multiline rows={3} maxLength={600} placeholder="e.g. Pictures should be 16:9. Include the date in the picture." value={text} onChange={(e) => setInstr(e.target.value)} hint="Shown at the top of the page." />
          <Switch label="Ask for an email address" description="So you can tell people when their slide is approved or sent back." checked={d.requireEmail} onChange={(v) => save({ requireEmail: v })} />
          <div><Button variant="primary" disabled={busy || instr === null} onClick={() => save({})}>Save instructions</Button></div>
          {d.waiting > 0 && <Banner tone="pending" title={`${d.waiting} sent in through the link ${d.waiting === 1 ? 'is' : 'are'} waiting`}>Open <a className="underline" href="/slides?status=pending">Slides awaiting approval</a> to review them.</Banner>}
        </div>
      </Card>
      <Card title="Good to know">
        <ul className="body flex list-disc flex-col gap-1 pl-5 text-muted">
          <li>Only pictures are accepted (JPG, PNG, WebP, GIF), up to 25 MB.</li>
          <li>The link is a secret: anyone who has it can send you slides, so share it with the people you trust.</li>
          <li>Each person can send a handful of slides every ten minutes, and the link pauses itself while 25 are waiting for review.</li>
        </ul>
      </Card>
    </div>
  );
}

// ---------------- Backup (export / import) ----------------
export function BackupTab() {
  const qc = useQueryClient(); const toast = useToast();
  const [file, setFile] = React.useState<File | null>(null); const [drafts, setDrafts] = React.useState(true); const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState(''); const [res, setRes] = React.useState<null | { created: Record<string, number>; skipped: string[] }>(null);
  const run = async () => {
    if (!file) return; setBusy(true); setErr(''); setRes(null);
    try { const fd = new FormData(); fd.append('drafts', drafts ? '1' : '0'); fd.append('file', file); setRes(await oapi.post('/import', fd)); toast('Import finished.'); await qc.invalidateQueries({ queryKey: ['o'] }); }
    catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  const c = res?.created; const NAMES: Record<string, string> = { slides: 'slides', assets: 'files', playlists: 'playlists', screens: 'screens', schedules: 'schedule blocks', locations: 'locations', groups: 'groups', boards: 'calendar slides' };
  return (
    <div className="flex flex-col gap-6">
      <Card title="Export">
        <p className="body text-muted">Download your slides, original pictures and videos, playlists, schedules, screens, locations and groups as one zip. Use it as a backup, or to move to another ChurchScreens. It does not include people, passwords, API tokens or connection keys.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="primary" icon="upload" href={`${orgBase()}/export`}>Download everything</Button>
          <Button href={`${orgBase()}/export?media=0`}>Download without files</Button>
        </div>
        <p className="caption mt-3 text-muted">With files, big libraries make big downloads. Without them you get a small file that only has your slides and setup.</p>
      </Card>
      <Card title="Import">
        <p className="body text-muted">Add the contents of an export to this church. Nothing here is replaced or deleted. Files are checked and processed again, like any upload, so videos take a while.</p>
        <div className="mt-4 flex flex-col gap-4">
          <label className="body flex flex-col gap-1">Export file (.zip)<input type="file" accept=".zip,application/zip" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRes(null); setErr(''); }} /></label>
          <Switch label="Bring slides in as drafts" description="Recommended. Off keeps each slide as it was, so published slides go live right away." checked={drafts} onChange={setDrafts} />
          {err && <Banner tone="offline" title="Couldn’t import">{err}</Banner>}
          {res && <Banner tone="live" title="Import finished">Added {Object.entries(c!).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${NAMES[k] ?? k}`).join(', ') || 'nothing new'}.{res.skipped.length > 0 && <ul className="mt-2 list-disc pl-5">{res.skipped.slice(0, 12).map((s, i) => <li key={i}>{s}</li>)}{res.skipped.length > 12 && <li>and {res.skipped.length - 12} more</li>}</ul>}
            <p className="mt-2">Screens come in unpaired. Pair each real display on the Screens page.</p></Banner>}
          <div><Button variant="primary" disabled={!file || busy} onClick={run}>{busy ? 'Importing… keep this page open' : 'Import'}</Button></div>
        </div>
        <p className="caption mt-3 text-muted">Locations, groups, screens and playlists that already have the same name are reused instead of duplicated. Slides and files are added again.</p>
      </Card>
    </div>
  );
}

// ---------------- Google sign-in ----------------
const ROLES = [{ value: 'viewer', label: 'Viewer: can look, cannot change anything' }, { value: 'editor', label: 'Editor: can make slides and playlists' }, { value: 'admin', label: 'Admin: can also manage screens, people and settings' }];

export function GoogleTab() {
  const q = useOrgQuery<any>(['google'], '/google'); const qc = useQueryClient(); const toast = useToast();
  const [f, setF] = React.useState<any>(null); const [secret, setSecret] = React.useState(''); const [useOwn, setUseOwn] = React.useState(false); const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState('');
  React.useEffect(() => { if (q.data && !f) { setF({ enabled: q.data.enabled, domain: q.data.domain, defaultRole: q.data.defaultRole, autoJoin: q.data.autoJoin, required: q.data.required, clientId: q.data.clientId }); setUseOwn(!q.data.serverClient || !!q.data.clientId); } }, [q.data, f]);
  if (q.isLoading || !f) return q.isError ? <ErrorNote error={q.error} /> : <Spinner />;
  const d = q.data; const set = (p: object) => setF((x: any) => ({ ...x, ...p }));
  const save = async () => {
    setErr(''); setBusy(true);
    try {
      await oapi.put('/google', { enabled: f.enabled, domain: f.domain, defaultRole: f.defaultRole, autoJoin: f.autoJoin, required: f.required, ...(useOwn ? { clientId: f.clientId, ...(secret ? { clientSecret: secret } : {}) } : { clearClient: true }) });
      setSecret(''); await qc.invalidateQueries({ queryKey: ['o'] }); toast('Saved.');
    } catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-6">
      <Card title="Sign in with Google">
        <p className="body text-muted">Let people at your church sign in with their Google Workspace account instead of a password. Only accounts on your domain are let in, and people who join this way start with the role you choose below.</p>
        <div className="mt-4 flex flex-col gap-4">
          {err && <Banner tone="offline" title="Couldn’t save">{err}</Banner>}
          <Switch label="Turn on Google sign-in" description="Adds a Sign in with Google button to the sign-in page." checked={f.enabled} onChange={(v) => set({ enabled: v })} />
          <TextField label="Your Google Workspace domain" placeholder="e.g. yourchurch.org" value={f.domain} onChange={(e) => set({ domain: e.target.value })} hint="Only accounts that end in this domain can sign in. Personal Gmail accounts are always refused." />
          <Select label="Role for new people" value={f.defaultRole} onChange={(e) => set({ defaultRole: e.target.value })} options={ROLES} />
          <Switch label="Let anyone on the domain join" description="Off: only people who already have an account here can use Google. On: the first sign-in creates their account." checked={f.autoJoin} onChange={(v) => set({ autoJoin: v })} />
          <Switch label="Require Google sign-in" description="People can no longer sign in with a password or an emailed link, and invitations are accepted by signing in with Google. Owners can still use their password, so a Google problem never locks you out." checked={!!f.required} onChange={(v) => set({ required: v, ...(v ? { enabled: true } : {}) })} />
          <p className="caption text-muted">Owners keep their role. An existing person's role is never changed by signing in with Google. You can change anyone's role later under Members.</p>
        </div>
      </Card>
      <Card title="Google client">
        <div className="flex flex-col gap-4">
          {d.serverClient && <Switch label="Use my own Google client" description={useOwn ? 'This church uses the client below.' : 'Using the client set up by whoever runs this server.'} checked={useOwn} onChange={setUseOwn} />}
          {useOwn && <>
            <TextField label="Client ID" placeholder="…apps.googleusercontent.com" value={f.clientId} onChange={(e) => set({ clientId: e.target.value })} autoComplete="off" />
            <TextField label="Client secret" type="password" placeholder={d.hasSecret ? `Saved (${d.secretHint}). Leave blank to keep it.` : ''} value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="new-password" />
          </>}
          <div className="flex flex-col gap-1"><span className="body-strong">Redirect address</span><code className="body break-all rounded border border-line p-2">{d.redirectUri}</code><span className="caption text-muted">Add this to the OAuth client’s <b>Authorized redirect URIs</b> in Google Cloud.</span></div>
          <div><Button variant="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></div>
        </div>
      </Card>
      <Card title="How to set up the client">
        <ol className="body flex list-decimal flex-col gap-1 pl-5">
          <li>In <b>Google Cloud Console</b>, open <b>APIs &amp; Services</b>, then <b>OAuth consent screen</b>, and choose <b>Internal</b>. That keeps it to your Workspace.</li>
          <li>Open <b>Credentials</b>, choose <b>Create credentials</b>, then <b>OAuth client ID</b>, and pick <b>Web application</b>.</li>
          <li>Paste the redirect address above into <b>Authorized redirect URIs</b>.</li>
          <li>Copy the <b>Client ID</b> and <b>Client secret</b> here and save.</li>
        </ol>
      </Card>
    </div>
  );
}
