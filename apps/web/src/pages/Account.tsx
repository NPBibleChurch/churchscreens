import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, Button, Card, SegmentedControl, Select, TextField } from '../ds';
import { Dialog, ErrorNote, PageHeader, Spinner, useConfirm, useToast } from '../ui';
import { api, errMsg, oapi } from '../lib/api';
import { useSession, useTheme } from '../lib/session';

export function AccountPage() {
  const { me } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const [pref, setPref] = useTheme(me.user!.theme);
  const [name, setName] = React.useState(me.user!.name);
  const [cur, setCur] = React.useState('');
  const [next, setNext] = React.useState('');
  const [err, setErr] = React.useState('');
  const [totp, setTotp] = React.useState<null | { secret: string; uri: string }>(null);
  const [code, setCode] = React.useState('');
  const [pw, setPw] = React.useState('');
  const run = async (fn: () => Promise<any>, ok: string) => { setErr(''); try { await fn(); toast(ok); await qc.invalidateQueries({ queryKey: ['me'] }); } catch (e) { setErr(errMsg(e)); } };
  return (
    <>
    <PageHeader title="Your account" sub="Your profile, password and sign-in. These follow you across every church you belong to." />
    <div className="flex max-w-2xl flex-col gap-6">
      {err && <Banner tone="offline">{err}</Banner>}
      <Card title="Profile">
        <div className="flex flex-col gap-4">
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <TextField label="Email" value={me.user!.email} disabled readOnly />
          <div><Button variant="primary" onClick={() => run(() => api.patch('/auth/me', { name }), 'Profile saved.')}>Save profile</Button></div>
        </div>
      </Card>
      <Card title="Appearance">
        <div className="flex flex-col gap-3">
          <p className="body text-muted">Choose how ChurchScreens looks on this device. System follows your computer’s setting.</p>
          <SegmentedControl label="Theme" options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} value={pref} onChange={(v) => setPref(v as any)} />
        </div>
      </Card>
      <Card title="Password">
        <div className="flex flex-col gap-4">
          <TextField label="Current password" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
          <TextField label="New password" type="password" autoComplete="new-password" hint="At least 10 characters." value={next} onChange={(e) => setNext(e.target.value)} />
          <div><Button disabled={!cur || next.length < 10} onClick={() => run(async () => { await api.post('/auth/password', { current: cur, next }); setCur(''); setNext(''); }, 'Password changed.')}>Change password</Button></div>
        </div>
      </Card>
      <Card title="Two-step sign-in">
        {me.user!.mfaEnabled ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-2"><Badge tone="live" dot>On</Badge><span className="body text-muted">An authenticator code is required when you sign in.</span></div>
            <TextField label="Password to turn it off" type="password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <div><Button variant="danger" disabled={!pw} onClick={() => run(async () => { await api.post('/auth/totp/disable', { password: pw }); setPw(''); }, 'Two-step sign-in is off.')}>Turn off</Button></div>
          </div>
        ) : totp ? (
          <div className="flex flex-col gap-4">
            <p className="body text-muted">Add this key to an authenticator app (1Password, Google Authenticator, Authy), then enter the 6-digit code it shows.</p>
            <code className="mono break-all rounded-md bg-sunk p-3" style={{ fontSize: 13 }}>{totp.secret}</code>
            <a href={totp.uri} className="caption font-semibold text-pine-ink underline">Open in an authenticator app</a>
            <TextField label="6-digit code" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
            <div><Button variant="primary" disabled={code.length < 6} onClick={() => run(async () => { await api.post('/auth/totp/enable', { code }); setTotp(null); setCode(''); }, 'Two-step sign-in is on.')}>Turn on</Button></div>
          </div>
        ) : (
          <div className="flex flex-col gap-3"><p className="body text-muted">Add a second step to protect your account, using any authenticator app.</p><div><Button onClick={() => run(async () => setTotp(await api.post('/auth/totp/setup')), 'Key generated.')}>Set up</Button></div></div>
        )}
      </Card>
    </div>
    </>
  );
}
