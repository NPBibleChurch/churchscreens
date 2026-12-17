import * as React from 'react';
import { Banner, Button, Select, TextField } from '../ds';
import { api, errMsg } from '../lib/api';

const TZS = ['America/New_York', 'America/Indiana/Indianapolis', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Berlin', 'Australia/Sydney'];

/** Creates another church (multi-tenant mode) and sends the user to it. */
export function NewOrgForm({ onCancel }: { onCancel?: () => void }) {
  const guess = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [name, setName] = React.useState('');
  const [timezone, setTimezone] = React.useState(guess);
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const tzs = TZS.includes(guess) ? TZS : [guess, ...TZS];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const o = await api.post('/orgs', { name, timezone });
      localStorage.setItem('cs-org', o.slug);
      window.location.assign(`/o/${o.slug}/`);
    } catch (x) { setErr(errMsg(x)); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {err && <Banner tone="offline">{err}</Banner>}
      <TextField label="Church name" required value={name} onChange={(e) => setName(e.target.value)} />
      <Select label="Time zone" hint="Schedules run in this time zone." value={timezone} onChange={(e) => setTimezone(e.target.value)} options={tzs} />
      <div className="flex gap-2">
        <Button variant="primary" type="submit" disabled={busy || name.trim().length < 2}>Create church</Button>
        {onCancel && <Button type="button" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  );
}
