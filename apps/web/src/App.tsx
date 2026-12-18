import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient, SessionProvider, urlOrgSlug, useMe } from './lib/session';
import { NewOrgForm } from './components/NewOrg';
import { api } from './lib/api';
import { Logo, Card } from './ds';
import { Spinner, ToastProvider } from './ui';
import { Shell } from './Shell';
import { LoginPage, SetupPage, InvitePage, MagicPage } from './pages/Auth';
import { DashboardPage } from './pages/Dashboard';
import { SlidesPage } from './pages/Slides';
import { SlideEditorPage } from './pages/SlideEditor';
import { CalendarBoardPage } from './pages/CalendarBoard';
import { SubmitPage } from './pages/Submit';
import { SlideDesignerPage } from './pages/SlideDesigner';
import { MediaPage } from './pages/Media';
import { PlaylistsPage } from './pages/Playlists';
import { SchedulePage } from './pages/Schedule';
import { ScreensPage } from './pages/Screens';
import { SettingsPage } from './pages/Settings';
import { AccountPage } from './pages/Account';
import { AdminPage } from './pages/Admin';
import { ScreenPreviewPage } from './pages/ScreenPreview';

/** Design-system links are plain <a href>; route same-origin clicks through the router. */
function LinkInterceptor() {
  const nav = useNavigate();
  React.useEffect(() => {
    const h = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement).closest?.('a');
      if (!a || a.target || a.hasAttribute('download')) return;
      const href = a.getAttribute('href');
      if (!href || href.startsWith('#') || /^[a-z]+:/i.test(href) || href.startsWith('//')) return;
      if (/^\/(api|blob|device)\//.test(href)) return;
      e.preventDefault();
      nav(href);
    };
    document.addEventListener('click', h);
    return () => document.removeEventListener('click', h);
  }, [nav]);
  return null;
}

/** Signed in, but in no church (for example after leaving the last one). */
function NoChurch() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-ground px-4 py-10 text-ink">
      <Logo size={40} />
      <div className="flex w-full max-w-md flex-col gap-5">
        <div className="flex flex-col gap-1 text-center"><h1 className="heading-1">Create your church</h1><p className="body text-muted">You aren’t in a church yet. Create one, or ask an admin to invite you.</p></div>
        <Card><NewOrgForm /></Card>
        <button type="button" className="caption text-center text-muted underline" onClick={async () => { await api.post('/auth/logout'); window.location.assign('/login'); }}>Sign out</button>
      </div>
    </div>
  );
}

function Gate() {
  const q = useMe();
  const loc = useLocation();
  // The public submission page works for anyone, signed in or not.
  if (loc.pathname.startsWith('/submit/')) return <Routes><Route path="/submit/:token" element={<SubmitPage />} /></Routes>;
  if (q.isLoading) return <div className="p-10"><Spinner /></div>;
  if (q.isError || !q.data) return <div className="p-10 body">Can’t reach the server. <button className="underline" onClick={() => q.refetch()}>Try again</button></div>;
  const me = q.data;
  const pub = ['/login', '/setup', '/invite', '/magic'].some((p) => loc.pathname.startsWith(p));
  if (me.needsSetup && !loc.pathname.startsWith('/setup')) return <Navigate to="/setup" replace />;
  if (!me.user) {
    if (pub) return (
      <Routes>
        <Route path="/login" element={<LoginPage me={me} />} />
        <Route path="/setup" element={<SetupPage me={me} />} />
        <Route path="/invite/:token" element={<InvitePage me={me} />} />
        <Route path="/magic" element={<MagicPage />} />
      </Routes>
    );
    return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  }
  if (loc.pathname === '/login' || loc.pathname === '/setup') return <Navigate to="/" replace />;
  if (!me.mode.selfHosted && !loc.pathname.startsWith('/invite') && !loc.pathname.startsWith('/magic')) {
    // Multi-tenant: the church is part of the address (/o/:slug/...). Send anyone without a valid one to theirs.
    if (me.orgs.length === 0) return <NoChurch />;
    const urlSlug = urlOrgSlug();
    if (!urlSlug || !me.orgs.some((o) => o.slug === urlSlug)) {
      const saved = localStorage.getItem('cs-org');
      const target = me.orgs.find((o) => o.slug === saved) ?? me.orgs[0];
      window.location.replace(`/o/${target.slug}${loc.pathname === '/' ? '/' : loc.pathname}${loc.search}`);
      return <div className="p-10"><Spinner /></div>;
    }
  }
  if (loc.pathname.startsWith('/invite') || loc.pathname.startsWith('/magic')) {
    return <Routes><Route path="/invite/:token" element={<InvitePage me={me} />} /><Route path="/magic" element={<MagicPage />} /></Routes>;
  }
  return (
    <SessionProvider me={me}>
      <Shell>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/slides" element={<SlidesPage />} />
          <Route path="/slides/design" element={<SlideDesignerPage />} />
          <Route path="/slides/calendar" element={<CalendarBoardPage />} />
          <Route path="/slides/calendar/:id" element={<CalendarBoardPage />} />
          <Route path="/slides/:id" element={<SlideEditorPage />} />
          <Route path="/media" element={<MediaPage />} />
          <Route path="/playlists" element={<PlaylistsPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/screens" element={<ScreensPage />} />
          <Route path="/screens/:id/preview" element={<ScreenPreviewPage />} />
          <Route path="/settings/*" element={<SettingsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/settings/account" element={<Navigate to="/account" replace />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Shell>
    </SessionProvider>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter basename={urlOrgSlug() ? `/o/${urlOrgSlug()}` : undefined}>
          <LinkInterceptor />
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
