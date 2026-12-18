import * as React from 'react';
import { useParams } from 'react-router-dom';
import { Banner, Button, Logo, TextField } from '../ds';
import { ApiError, api, errMsg } from '../lib/api';

type Info = { church: string; instructions: string; requireEmail: boolean; maxMb: number };

/** The page behind a church's submission link. No account needed. */
export function SubmitPage() {
  const { token = '' } = useParams();
  const [info, setInfo] = React.useState<Info | null>(null); const [gone, setGone] = React.useState(false);
  const [f, setF] = React.useState({ name: '', email: '', title: '', notes: '', startsAt: '', endsAt: '', website: '' });
  const [file, setFile] = React.useState<File | null>(null); const [preview, setPreview] = React.useState(''); const [busy, setBusy] = React.useState(false); const [err, setErr] = React.useState(''); const [done, setDone] = React.useState(false);
  React.useEffect(() => { api.get<Info>(`/submit/${token}`).then(setInfo).catch((e) => { if (e instanceof ApiError && e.status === 404) setGone(true); else setErr(errMsg(e)); }); }, [token]);
  React.useEffect(() => { if (!file) { setPreview(''); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!file) { setErr('Choose a picture to send.'); return; }
    if (info && file.size > info.maxMb * 1048576) { setErr(`That picture is larger than ${info.maxMb} MB. Try a smaller one.`); return; }
    setBusy(true);
    try {
      const fd = new FormData(); for (const [k, v] of Object.entries(f)) if (v) fd.append(k, v); fd.append('file', file);
      await api.post(`/submit/${token}`, fd); setDone(true);
    } catch (e2) { setErr(errMsg(e2)); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-h-screen flex-col items-center gap-6 bg-ground px-4 py-10 text-ink">
      <Logo size={36} />
      <div className="flex w-full max-w-lg flex-col gap-5">
        {gone ? (
          <div className="flex flex-col gap-2 text-center"><h1 className="heading-1">This link isn’t active</h1><p className="body text-muted">It may have been turned off or replaced. Ask the church for the current link.</p></div>
        ) : !info ? (err ? <Banner tone="offline" title="Something went wrong">{err}</Banner> : <p className="body text-muted text-center">Loading…</p>) : done ? (
          <div className="flex flex-col gap-3 text-center"><h1 className="heading-1">Thank you!</h1><p className="body text-muted">{info.church} will look at your slide before it goes on a screen.{f.email ? ' We’ll email you when it’s approved or if it needs a change.' : ''}</p>
            <div><Button onClick={() => { setDone(false); setFile(null); setF({ name: f.name, email: f.email, title: '', notes: '', startsAt: '', endsAt: '', website: '' }); }}>Send another</Button></div></div>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4 rounded-lg border border-line bg-surface p-6" noValidate>
            <div className="flex flex-col gap-1"><h1 className="heading-1">Send a slide to {info.church}</h1>{info.instructions ? <p className="body whitespace-pre-line text-muted">{info.instructions}</p> : <p className="body text-muted">Send a picture for the church screens. It will be reviewed before it plays.</p>}</div>
            {err && <Banner tone="offline" title="Couldn’t send">{err}</Banner>}
            <TextField label="Your name" value={f.name} onChange={set('name')} autoComplete="name" maxLength={80} />
            <TextField label={info.requireEmail ? 'Your email' : 'Your email (optional)'} type="email" value={f.email} onChange={set('email')} autoComplete="email" hint="We’ll tell you when it’s approved." />
            <TextField label="What is it called?" placeholder="e.g. Fall Festival" value={f.title} onChange={set('title')} maxLength={100} />
            <div className="flex flex-col gap-2">
              <label className="body-strong" htmlFor="pic">Picture</label>
              <input id="pic" type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {preview ? <img src={preview} alt="Your picture" className="w-full rounded-lg border border-line" style={{ aspectRatio: '16 / 9', objectFit: 'contain', background: '#0b0f0d' }} /> : <span className="caption text-muted">Wide (16:9) pictures fill the screen best. Up to {info.maxMb} MB.</span>}
            </div>
            <div className="flex flex-wrap gap-4">
              <div style={{ flex: '1 1 160px' }}><TextField label="First day to show (optional)" type="date" value={f.startsAt} onChange={set('startsAt')} /></div>
              <div style={{ flex: '1 1 160px' }}><TextField label="Last day to show (optional)" type="date" value={f.endsAt} onChange={set('endsAt')} /></div>
            </div>
            <TextField label="Anything we should know? (optional)" multiline rows={3} maxLength={500} value={f.notes} onChange={set('notes')} />
            <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set('website')} /></label></div>
            <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send it in'}</Button>
          </form>
        )}
        <p className="caption text-center text-faint">Powered by ChurchScreens</p>
      </div>
    </div>
  );
}
