import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Avatar, Logo, NavItem } from './ds';
import { Dialog, Ico } from './ui';
import { NewOrgForm } from './components/NewOrg';
import { api, oapi } from './lib/api';
import { useLiveUpdates, useSession, useTheme, queryClient } from './lib/session';

const NAV: { id: string; label: string; icon: any; to: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', to: '/' },
  { id: 'slides', label: 'Slides', icon: 'slides', to: '/slides' },
  { id: 'playlists', label: 'Playlists', icon: 'playlists', to: '/playlists' },
  { id: 'schedule', label: 'Schedule', icon: 'schedule', to: '/schedule' },
  { id: 'screens', label: 'Screens', icon: 'screens', to: '/screens' },
  { id: 'media', label: 'Media', icon: 'media', to: '/media' },
  { id: 'settings', label: 'Settings', icon: 'settings', to: '/settings' },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { me, org, role, can, setOrgSlug } = useSession();
  const loc = useLocation();
  const nav = useNavigate();
  const [creating, setCreating] = React.useState(false);
  useTheme(me.user!.theme); // applies the saved theme app-wide; it is changed on the Your account page
  const counts = useQuery({ queryKey: ['o', org?.id, 'slide-counts'], queryFn: () => oapi.get('/slides?limit=1'), enabled: !!org && can('admin') });
  const active = NAV.find((n) => n.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(n.to))?.id;
  const logout = async () => { await api.post('/auth/logout'); queryClient.clear(); nav('/login'); window.location.reload(); };
  return (
    <div className="flex min-h-full flex-col gap-6 px-3 py-5" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) onNavigate?.(); }}>
      <div className="flex flex-col gap-1 px-2">
        <Logo size={28} />
        {me.mode.selfHosted ? (
          <span className="caption text-faint" style={{ paddingLeft: 38 }}>{org?.name}</span>
        ) : (
          <select aria-label="Church" value={org?.slug} onChange={(e) => e.target.value === '__new' ? setCreating(true) : setOrgSlug(e.target.value)} className="caption rounded-sm border border-line bg-surface py-1 text-ink" style={{ marginLeft: 34, minHeight: 32, paddingTop: 4, paddingBottom: 4, maxWidth: 'calc(100% - 34px)' }}>
            {me.orgs.map((o) => <option key={o.id} value={o.slug}>{o.name}</option>)}
            <option value="__new">＋ New church…</option>
          </select>
        )}
        <Dialog open={creating} onClose={() => setCreating(false)} title="Create a church"><NewOrgForm onCancel={() => setCreating(false)} /></Dialog>
      </div>
      <nav aria-label="Main" className="flex flex-col" style={{ gap: 2 }}>
        {NAV.map((n) => (
          <NavItem key={n.id} label={n.label} icon={n.icon} href={n.to} active={n.id === active} count={n.id === 'slides' && counts.data?.counts?.pending ? counts.data.counts.pending : undefined} />
        ))}
        {me.instanceAdmin && !me.mode.selfHosted && <NavItem label="Instance" icon="settings" href="/admin" active={loc.pathname === '/admin'} />}
      </nav>
      <div className="min-h-6 grow" />
      <div className="flex items-center gap-3 border-t border-line px-2 pt-3">
        <Link to="/account" title="Your account" aria-label="Your account" className={`-mx-1 flex min-w-0 grow items-center gap-3 rounded-md px-1 py-1 hover:bg-sunk ${loc.pathname === '/account' ? 'bg-sunk' : ''}`}>
          <Avatar name={me.user!.name} />
          <div className="flex min-w-0 grow flex-col">
            <span className="body-strong truncate">{me.user!.name}</span>
            <span className="caption text-faint" style={{ textTransform: 'capitalize' }}>{role}</span>
          </div>
        </Link>
        <button type="button" aria-label="Sign out" title="Sign out" onClick={logout} className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-sunk hover:text-ink"><Ico name="logout" /></button>
      </div>
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { org, me } = useSession();
  const [open, setOpen] = React.useState(false);
  const loc = useLocation();
  useLiveUpdates(!!org, me.mode.selfHosted ? undefined : org?.slug);
  React.useEffect(() => { setOpen(false); window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <div className="flex min-h-screen bg-ground text-ink" style={{ fontFamily: 'var(--font-sans)' }}>
      <aside className="hidden w-60 shrink-0 border-r border-line bg-surface lg:block" aria-label="Sidebar"><div className="sticky top-0 h-screen overflow-y-auto"><Sidebar /></div></aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" style={{ background: 'rgba(8,20,16,.5)' }} onClick={() => setOpen(false)}>
          <aside className="h-full w-64 overflow-y-auto border-r border-line bg-surface" onClick={(e) => e.stopPropagation()}><Sidebar onNavigate={() => setOpen(false)} /></aside>
        </div>
      )}
      <div className="flex min-w-0 grow flex-col">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-surface px-4 py-3 lg:hidden">
          <button type="button" aria-label="Open menu" onClick={() => setOpen(true)} className="flex h-9 w-9 items-center justify-center rounded-md text-ink hover:bg-sunk"><Ico name="menu" /></button>
          <Logo size={24} />
        </header>
        <main className="body mx-auto flex w-full min-w-0 max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
