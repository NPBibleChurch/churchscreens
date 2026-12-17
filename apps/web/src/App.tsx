import * as React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient, SessionProvider, useMe } from './lib/session';
import { Spinner, ToastProvider } from './ui';
import { Shell } from './Shell';
import { LoginPage, SetupPage, InvitePage, MagicPage } from './pages/Auth';
import { DashboardPage } from './pages/Dashboard';
import { SlidesPage } from './pages/Slides';
import { SlideEditorPage } from './pages/SlideEditor';
import { MediaPage } from './pages/Media';
import { PlaylistsPage } from './pages/Playlists';
import { SchedulePage } from './pages/Schedule';
import { ScreensPage } from './pages/Screens';
import { SettingsPage } from './pages/Settings';
import { AccountPage } from './pages/Account';
import { AdminPage } from './pages/Admin';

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

function Gate() {
  const q = useMe();
  const loc = useLocation();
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
  if (loc.pathname.startsWith('/invite') || loc.pathname.startsWith('/magic')) {
    return <Routes><Route path="/invite/:token" element={<InvitePage me={me} />} /><Route path="/magic" element={<MagicPage />} /></Routes>;
  }
  return (
    <SessionProvider me={me}>
      <Shell>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/slides" element={<SlidesPage />} />
          <Route path="/slides/:id" element={<SlideEditorPage />} />
          <Route path="/media" element={<MediaPage />} />
          <Route path="/playlists" element={<PlaylistsPage />} />
          <Route path="/schedule" element={<SchedulePage />} />
          <Route path="/screens" element={<ScreensPage />} />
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
        <BrowserRouter>
          <LinkInterceptor />
          <Gate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
