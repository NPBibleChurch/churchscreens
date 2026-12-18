import * as React from 'react';
import { useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, Button, Card, Select, Switch, TextField } from '../ds';
import { Spinner, useConfirm, useToast } from '../ui';
import { errMsg, oapi } from '../lib/api';
import { useOrgQuery } from '../lib/session';
import { TagPicker } from '../components/TagPicker';

export function PlanningCenterTab() {
  const q = useOrgQuery<any>(['pco'], '/pco');
  const qc = useQueryClient(); const toast = useToast(); const loc = useLocation(); const [confirm, confirmNode] = useConfirm();
  const [err, setErr] = React.useState(''); const [busy, setBusy] = React.useState('');
  const [appId, setAppId] = React.useState(''); const [secret, setSecret] = React.useState('');
  const connected = !!q.data?.connected;
  const tags = useOrgQuery<any[]>(['pco-tags'], '/calendar/tags', { enabled: connected });
  const [o, setO] = React.useState<any>(null);
  React.useEffect(() => { if (q.data?.options) setO({ ...q.data.options, leadDays: String(q.data.options.leadDays), excludeWords: q.data.options.excludeWords.join(', ') }); }, [q.data]);
  React.useEffect(() => {
    const f = new URLSearchParams(loc.search).get('pco');
    if (f === 'connected') toast('Planning Center connected.'); else if (f === 'denied') setErr('Planning Center did not give access. Connect again when you are ready.'); else if (f === 'failed') setErr('Planning Center could not finish connecting. Try again.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (q.isLoading || !q.data) return <Spinner />;
  const d = q.data;
  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['o'] }); };
  const run = async (name: string, fn: () => Promise<void>) => { setErr(''); setBusy(name); try { await fn(); } catch (e) { setErr(errMsg(e)); } finally { setBusy(''); } };
  const oauth = () => run('oauth', async () => { const r = await oapi.post<{ url: string }>('/pco/oauth/start', {}); window.location.assign(r.url); });
  const token = () => run('token', async () => { await oapi.put('/pco/token', { appId, secret }); setAppId(''); setSecret(''); await refresh(); toast('Planning Center connected.'); });
  const test = () => run('test', async () => { const r = await oapi.post<any>('/pco/test', {}); toast(`Connected to ${r.account ?? 'Planning Center'}.`); });
  const disconnect = async () => {
    if (!(await confirm('Disconnect Planning Center?', 'This removes the saved connection. Calendar slides stop updating and keep their last picture. You can connect again any time.', 'Disconnect'))) return;
    await run('disconnect', async () => { await oapi.del('/pco'); await refresh(); toast('Planning Center disconnected.'); });
  };
  const saveOptions = () => run('opts', async () => {
    await oapi.put('/pco/options', { leadDays: Math.max(0, Math.min(120, Number(o.leadDays) || 0)), endMode: o.endMode, visibility: o.visibility, boardEnabled: o.boardEnabled !== false, includeTagIds: o.includeTagIds, excludeTagIds: o.excludeTagIds, excludeWords: o.excludeWords.split(',').map((w: string) => w.trim()).filter(Boolean) });
    await refresh(); toast('Calendar settings saved.');
  });

  return (
    <div className="max-w-2xl">
      {err && <div className="mb-4"><Banner tone="offline">{err}</Banner></div>}
      <Card title="Planning Center Calendar">
        <div className="flex flex-col gap-4">
          <p className="body text-muted">ChurchScreens reads your Planning Center Calendar, and only reads it. It never changes anything in Planning Center. With it you can start a slide from a calendar event, and keep a “This week at church” slide up to date by itself.</p>
          {connected ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone="live">Connected</Badge>
                <span className="body">{d.account ? `${d.account}` : 'Planning Center'} · {d.kind === 'oauth' ? 'signed in with Planning Center' : `personal access token ${d.hint ?? ''}`}</span>
              </div>
              <div className="flex flex-wrap gap-2"><Button onClick={test} disabled={!!busy}>{busy === 'test' ? 'Testing…' : 'Test connection'}</Button><Button variant="danger" onClick={disconnect} disabled={!!busy}>Disconnect</Button></div>
            </>
          ) : d.oauthAvailable ? (
            <div className="flex flex-col gap-3">
              <p className="body">Sign in to Planning Center and allow read access to Calendar.</p>
              <div><Button variant="primary" onClick={oauth} disabled={!!busy}>{busy === 'oauth' ? 'Opening…' : 'Connect with Planning Center'}</Button></div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="body">Create a personal access token at <a className="underline" href="https://api.planningcenteronline.com/personal_access_tokens" target="_blank" rel="noreferrer">api.planningcenteronline.com/personal_access_tokens</a>, then paste its Application ID and Secret here. Use an account that can see the calendar. The secret is stored encrypted and is never shown again.</p>
              <TextField label="Application ID" autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} />
              <TextField label="Secret" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
              <div><Button variant="primary" onClick={token} disabled={!!busy || appId.trim().length < 8 || secret.trim().length < 8}>{busy === 'token' ? 'Connecting…' : 'Connect'}</Button></div>
              <p className="caption text-faint">Server owners can instead set <code>PCO_CLIENT_ID</code> and <code>PCO_CLIENT_SECRET</code> to offer a “Connect with Planning Center” button here.</p>
            </div>
          )}
        </div>
      </Card>
      {connected && o && (
        <Card title="Calendar settings" style={{ marginTop: 24 }}>
          <div className="flex flex-col gap-4">
            <Switch label="“This week at church” slides" description="Lets people create calendar slides that redraw themselves. Turn off to stop them all updating. The From calendar picker keeps working." checked={o.boardEnabled !== false} onChange={(v) => setO({ ...o, boardEnabled: v })} />
            <p className="body text-muted">These apply to the calendar picker and to every “This week at church” slide. Each calendar slide can narrow them further.</p>
            <Select label="Events to include" value={o.visibility} onChange={(e) => setO({ ...o, visibility: e.target.value })} options={[{ value: 'church-center', label: 'Only events published to Church Center' }, { value: 'all', label: 'All approved events' }]} hint="Canceled events and events still waiting for approval are always left out." />
            <TagPicker label="Only events tagged" tags={tags.data ?? []} value={o.includeTagIds} onChange={(v) => setO({ ...o, includeTagIds: v })} />
            <TagPicker label="Never show events tagged" tags={tags.data ?? []} value={o.excludeTagIds} onChange={(v) => setO({ ...o, excludeTagIds: v })} />
            <TextField label="Hide events whose name contains" hint="Separate words with commas, for example: setup, staff, rehearsal" value={o.excludeWords} onChange={(e) => setO({ ...o, excludeWords: e.target.value })} />
            <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              <TextField label="Start showing a slide (days before)" type="number" min={0} max={120} value={o.leadDays} onChange={(e) => setO({ ...o, leadDays: e.target.value })} hint="When you start a slide from an event. 0 starts it now." />
              <Select label="Stop showing a slide" value={o.endMode} onChange={(e) => setO({ ...o, endMode: e.target.value })} options={[{ value: 'end-of-day', label: 'At the end of the event day' }, { value: 'end', label: 'When the event ends' }]} />
            </div>
            <div><Button variant="primary" onClick={saveOptions} disabled={!!busy}>{busy === 'opts' ? 'Saving…' : 'Save calendar settings'}</Button></div>
          </div>
        </Card>
      )}
      {confirmNode}
    </div>
  );
}
