import * as React from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Banner, Button, Card, Logo, TextField, Select } from '../ds';
import { api, errMsg, ApiError } from '../lib/api';
import { queryClient, urlOrgSlug, type Me } from '../lib/session';
import { Spinner } from '../ui';
import { GoogleButton } from '../components/GoogleButton';

function Frame({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-ground px-4 py-10 text-ink">
      <Logo size={40} />
      <div className="flex w-full max-w-md flex-col gap-5">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="heading-1">{title}</h1>
          {sub && <p className="body text-muted">{sub}</p>}
        </div>
        <Card>{children}</Card>
      </div>
    </div>
  );
}

const done = async (nav: (p: string) => void, to = '/') => { await queryClient.invalidateQueries({ queryKey: ['me'] }); nav(to); };

export function LoginPage({ me }: { me: Me }) {
  const nav = useNavigate();
  const loc = useLocation() as any;
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [totp, setTotp] = React.useState('');
  const [needTotp, setNeedTotp] = React.useState(false);
  const [err, setErr] = React.useState('');
  const [info, setInfo] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [mode, setMode] = React.useState<'password' | 'magic'>('password');
  const slug = urlOrgSlug();
  const [google, setGoogle] = React.useState<{ enabled: boolean; domain: string | null; required?: boolean } | null>(null);
  const [showPw, setShowPw] = React.useState(false);
  React.useEffect(() => { api.get(`/auth/google/info${slug ? `?org=${encodeURIComponent(slug)}` : ''}`).then(setGoogle).catch(() => setGoogle(null)); }, [slug]);
  const hideForm = !!google?.required && !showPw;
  const gErr = new URLSearchParams(window.location.search).get('google');
  const gMsg: Record<string, string> = { wrong_domain: `Only ${google?.domain ? `@${google.domain}` : 'your church’s Google'} accounts can sign in this way.`, not_a_member: 'There is no ChurchScreens account for that Google account yet. Ask an admin to invite you.', unverified: 'Google has not verified that email address.', cancelled: 'Google sign-in was cancelled.', expired: 'That sign-in took too long. Try again.', not_configured: 'Google sign-in is not turned on.' };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setInfo(''); setBusy(true);
    try {
      if (mode === 'magic') { await api.post('/auth/magic', { email }); setInfo('If that email has an account, a sign-in link is on its way. It works once and expires in 15 minutes.'); }
      else { await api.post('/auth/login', { email, password, ...(needTotp ? { totp } : {}) }); await done(nav, loc.state?.from ?? '/'); }
    } catch (x) {
      if (x instanceof ApiError && x.code === 'totp_required') { setNeedTotp(true); setErr(''); setInfo(x.message); }
      else setErr(errMsg(x));
    } finally { setBusy(false); }
  };
  return (
    <Frame title="Welcome back" sub="Sign in to manage your screens.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {gErr && <Banner tone="offline">{gMsg[gErr] ?? 'Google sign-in did not work. Try again, or use your email.'}</Banner>}
        {google?.enabled && <>
          <GoogleButton onClick={() => { window.location.href = `/api/v1/auth/google/start${slug ? `?org=${encodeURIComponent(slug)}` : ''}`; }} />
          {!hideForm && <p className="caption text-center text-muted">or use your email</p>}
        </>}
        {hideForm && <button type="button" className="caption self-center font-semibold text-pine-ink underline" onClick={() => setShowPw(true)}>Owner sign-in with a password</button>}
        {err && <Banner tone="offline">{err}</Banner>}
        {info && <Banner tone="info">{info}</Banner>}
        {!hideForm && <>
        <TextField label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode === 'password' && <TextField label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        {needTotp && <TextField label="Authenticator code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={totp} onChange={(e) => setTotp(e.target.value)} />}
        <Button variant="primary" type="submit" disabled={busy}>{mode === 'magic' ? 'Email me a sign-in link' : 'Sign in'}</Button>
        <button type="button" className="caption self-center font-semibold text-pine-ink underline" onClick={() => { setMode(mode === 'password' ? 'magic' : 'password'); setErr(''); setInfo(''); }}>
          {mode === 'password' ? 'Email me a sign-in link instead' : 'Use my password instead'}
        </button>
        </>}
        {me.mode.allowSignup && <p className="caption text-center text-muted">New church? <a href="/setup" className="font-semibold text-pine-ink underline">Create an account</a></p>}
      </form>
    </Frame>
  );
}

const TZS = ['America/New_York', 'America/Indiana/Indianapolis', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'Europe/London', 'Europe/Berlin', 'Australia/Sydney'];
export function SetupPage({ me }: { me: Me }) {
  const nav = useNavigate();
  const guess = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [f, setF] = React.useState({ orgName: '', name: '', email: '', password: '', timezone: guess });
  const [err, setErr] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  const multi = !me.mode.selfHosted;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await api.post(multi ? '/auth/signup' : '/setup', f); await done(nav); } catch (x) { setErr(errMsg(x)); } finally { setBusy(false); }
  };
  const tzs = TZS.includes(guess) ? TZS : [guess, ...TZS];
  return (
    <Frame title={multi ? 'Create your church' : 'Set up ChurchScreens'} sub={multi ? 'Start with a free account.' : 'Create the first account. You’ll be the owner.'}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {err && <Banner tone="offline">{err}</Banner>}
        <TextField label="Church name" required value={f.orgName} onChange={set('orgName')} placeholder="Grace Community Church" />
        <Select label="Time zone" hint="Schedules run in this time zone." value={f.timezone} onChange={set('timezone')} options={tzs} />
        <TextField label="Your name" required autoComplete="name" value={f.name} onChange={set('name')} />
        <TextField label="Email" type="email" required autoComplete="username" value={f.email} onChange={set('email')} />
        <TextField label="Password" type="password" required minLength={10} autoComplete="new-password" hint="At least 10 characters." value={f.password} onChange={set('password')} />
        <Button variant="primary" type="submit" disabled={busy}>Create account</Button>
      </form>
    </Frame>
  );
}

export function InvitePage({ me }: { me: Me }) {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [inv, setInv] = React.useState<any>(null);
  const [err, setErr] = React.useState('');
  const [name, setName] = React.useState('');
  const [password, setPassword] = React.useState('');
  React.useEffect(() => { api.get(`/auth/invite/${token}`).then(setInv).catch((e) => setErr(errMsg(e))); }, [token]);
  if (err && !inv) return <Frame title="Invitation unavailable"><Banner tone="offline">{err}</Banner></Frame>;
  if (!inv) return <Frame title="Invitation"><Spinner /></Frame>;
  const needAccount = !inv.hasAccount;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api.post('/auth/invite/accept', { token, ...(needAccount ? { name, password } : {}) }); await done(nav); } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <Frame title={`Join ${inv.orgName}`} sub={`You’ve been invited as ${inv.role === 'admin' ? 'an' : 'a'} ${inv.role}.`}>
      {inv.googleRequired ? (
        <div className="flex flex-col gap-4">
          <p className="body text-muted">{inv.orgName} uses Google to sign in. Sign in with the Google account for {inv.email} and you will be added with the role you were invited as.</p>
          <GoogleButton onClick={() => { window.location.href = `/api/v1/auth/google/start${me.mode.selfHosted ? '' : `?org=${encodeURIComponent(inv.orgSlug)}`}`; }} />
        </div>
      ) : (
      <form onSubmit={submit} className="flex flex-col gap-4">
        {err && <Banner tone="offline">{err}</Banner>}
        <TextField label="Email" value={inv.email} readOnly disabled />
        {needAccount && <><TextField label="Your name" required value={name} onChange={(e) => setName(e.target.value)} /><TextField label="Choose a password" type="password" minLength={10} required hint="At least 10 characters." value={password} onChange={(e) => setPassword(e.target.value)} /></>}
        {!needAccount && !me.user && <p className="body text-muted">You already have an account. <a className="font-semibold text-pine-ink underline" href="/login">Sign in</a> as {inv.email}, then open this link again.</p>}
        <Button variant="primary" type="submit" disabled={!needAccount && !me.user}>Accept invitation</Button>
      </form>
      )}
    </Frame>
  );
}

export function MagicPage() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [err, setErr] = React.useState('');
  const ran = React.useRef(false);
  React.useEffect(() => {
    if (ran.current) return; ran.current = true;
    const token = sp.get('token') ?? '';
    const expired = 'That sign-in link has expired, was already used, or is incomplete. Ask for a new one on the sign-in page.';
    if (token.length < 10) { setErr(expired); return; }
    api.post('/auth/magic/verify', { token }).then(() => done(nav)).catch((e) => { const m = errMsg(e); setErr(/too small|expected|invalid/i.test(m) ? expired : m); });
  }, [sp, nav]);
  return <Frame title="Signing you in">{err ? <><Banner tone="offline">{err}</Banner><a className="body mt-3 inline-block font-semibold text-pine-ink underline" href="/login">Back to sign in</a></> : <Spinner label="Checking your link" />}</Frame>;
}
