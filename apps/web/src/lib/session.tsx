import * as React from 'react';
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, oapi, setOrgPrefix } from './api';

export type Role = 'owner' | 'admin' | 'editor' | 'viewer';
export const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };
export interface Me {
  mode: { selfHosted: boolean; allowSignup: boolean };
  needsSetup: boolean;
  user: null | { id: string; email: string; name: string; theme: 'system' | 'light' | 'dark'; mfaEnabled: boolean };
  orgs: { id: string; name: string; slug: string; role: Role; timezone: string }[];
  instanceAdmin: boolean;
}

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15_000, refetchOnWindowFocus: false } } });

const Ctx = React.createContext<{ me: Me; org: Me['orgs'][number] | null; role: Role; can: (r: Role) => boolean; setOrgSlug: (s: string) => void; reloadMe: () => Promise<void> } | null>(null);

export function useMe() { return useQuery<Me>({ queryKey: ['me'], queryFn: () => api.get('/auth/me'), staleTime: 60_000 }); }

/** The org slug in the address bar (/o/:slug/...), or null. */
export function urlOrgSlug(): string | null { return window.location.pathname.match(/^\/o\/([^/]+)/)?.[1] ?? null; }

export function SessionProvider({ me, children }: { me: Me; children: React.ReactNode }) {
  const qc = useQueryClient();
  // Multi-tenant installs keep the org in the URL (/o/:slug/...); the router's basename already carries it.
  const slug = urlOrgSlug() ?? localStorage.getItem('cs-org') ?? '';
  const org = me.orgs.find((o) => o.slug === slug) ?? me.orgs[0] ?? null;
  // Prefix must be in place before any child query runs, so set it during render.
  setOrgPrefix(me.mode.selfHosted || !org ? '' : `/orgs/${org.slug}`);
  const value = React.useMemo(() => {
    const role = org?.role ?? 'viewer';
    return {
      me, org, role,
      can: (r: Role) => RANK[role] >= RANK[r],
      // A full navigation to the other org's URL: nothing from the old org can linger in memory.
      setOrgSlug: (s: string) => { localStorage.setItem('cs-org', s); window.location.assign(`/o/${s}/`); },
      reloadMe: async () => { await qc.invalidateQueries({ queryKey: ['me'] }); },
    };
  }, [me, org, qc]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useSession() { const v = React.useContext(Ctx); if (!v) throw new Error('No session'); return v; }

/** Org-scoped query. Keys include the org so switching orgs never shows another org's data. */
export function useOrgQuery<T = any>(key: unknown[], path: string, opts: { enabled?: boolean; refetchInterval?: number } = {}) {
  const { org } = useSession();
  return useQuery<T>({ queryKey: ['o', org?.id, ...key], queryFn: () => oapi.get<T>(path), ...opts });
}

// ---- theme ----
export type ThemePref = 'system' | 'light' | 'dark';
export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
}
export function useTheme(saved?: ThemePref) {
  const [pref, setPref] = React.useState<ThemePref>(() => (localStorage.getItem('cs-theme') as ThemePref) || saved || 'system');
  React.useEffect(() => { applyTheme(pref); localStorage.setItem('cs-theme', pref); }, [pref]);
  React.useEffect(() => {
    if (pref !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const h = () => applyTheme('system');
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [pref]);
  // Keep every component that uses the hook in step (the sidebar applies the theme, the account page changes it).
  React.useEffect(() => { const h = (e: Event) => setPref((e as CustomEvent<ThemePref>).detail); window.addEventListener('cs-theme-change', h); return () => window.removeEventListener('cs-theme-change', h); }, []);
  const set = React.useCallback((p: ThemePref) => { setPref(p); window.dispatchEvent(new CustomEvent('cs-theme-change', { detail: p })); api.patch('/auth/me', { theme: p }).catch(() => {}); }, []);
  return [pref, set] as const;
}

// ---- live updates ----
const ALL = Symbol('all');
/** Queries that show live screen state. Everything else is left alone on a heartbeat. */
const LIVE_SCREEN_KEYS = new Set(['screens', 'dashboard', 'screen-logs', 'timeline-bar']);
export function useLiveUpdates(enabled: boolean, orgSlug?: string) {
  const qc = useQueryClient();
  React.useEffect(() => {
    if (!enabled) return;
    let ws: WebSocket | null = null; let closed = false; let t: any; let debounce: any; let pending: Set<string> | typeof ALL | null = null;
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/api/v1/events${orgSlug ? `?org=${encodeURIComponent(orgSlug)}` : ''}`);
      ws.onmessage = (m) => {
        let e: { type?: string } = {};
        try { e = JSON.parse(String(m.data)); } catch { /* treat as a general change */ }
        if (e.type === 'hello') return; // sent on every connect; nothing has changed
        // Screen heartbeats arrive constantly. Refresh only what shows live screen state, not every list (and every thumbnail) on the page.
        const only = e.type === 'screen.heartbeat' || e.type === 'screen.status' ? LIVE_SCREEN_KEYS : null;
        pending = only && pending ? (pending === ALL ? ALL : new Set([...pending, ...only])) : only ?? ALL;
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          const keys = pending; pending = null;
          qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'o' && (keys === ALL || keys === null || keys.has(String(q.queryKey[2] ?? q.queryKey[1]))) });
        }, 250);
      };
      ws.onclose = () => { if (!closed) t = setTimeout(connect, 3000); };
    };
    connect();
    return () => { closed = true; clearTimeout(t); clearTimeout(debounce); ws?.close(); };
  }, [enabled, orgSlug, qc]);
}
