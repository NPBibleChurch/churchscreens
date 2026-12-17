import * as React from 'react';
import { Badge, Button, Icon } from './ds';

// ---------- extra icons (the design system ships a small set; these follow its 24px / 2px-stroke style) ----------
const PATHS: Record<string, React.ReactNode> = {
  'chevron-up': <path d="M6 15l6-6 6 6" />,
  'chevron-down': <path d="M6 9l6 6 6-6" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></>,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" /></>,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  grip: <><circle cx="9" cy="6" r="1" /><circle cx="15" cy="6" r="1" /><circle cx="9" cy="12" r="1" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="18" r="1" /><circle cx="15" cy="18" r="1" /></>,
  film: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /></>,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>,
  broadcast: <><circle cx="12" cy="12" r="2" /><path d="M7.5 7.5a6 6 0 0 0 0 9M16.5 7.5a6 6 0 0 1 0 9M4.5 4.5a10 10 0 0 0 0 15M19.5 4.5a10 10 0 0 1 0 15" /></>,
  logout: <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1" /></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="13" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /></>,
  shuffle: <path d="M3 7h3a5 5 0 0 1 4 2l4 6a5 5 0 0 0 4 2h3M18 4l3 3-3 3M3 17h3a5 5 0 0 0 3-1M14 8a5 5 0 0 1 4-1h3M18 14l3 3-3 3" />,
  key: <><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M16 7l3 3" /></>,
  terminal: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 10l3 2-3 2M13 14h4" /></>,
  power: <path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0" />,
  eye: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
};
export function Ico({ name, size = 18, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={{ flexShrink: 0 }}>
      {PATHS[name]}
    </svg>
  );
}

export function IconButton({ name, label, onClick, danger, disabled, size = 18 }: { name: string; label: string; onClick?: (e: React.MouseEvent) => void; danger?: boolean; disabled?: boolean; size?: number }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-sunk disabled:opacity-40 ${danger ? 'text-offline-ink' : 'text-muted hover:text-ink'}`}><Ico name={name} size={size} /></button>
  );
}

// ---------- layout ----------
export function PageHeader({ title, sub, actions, badges }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode; badges?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="heading-1">{title}</h1>
          {badges}
        </div>
        {sub && <p className="body text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="caption flex gap-2 text-faint">
      {items.map((it, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span aria-hidden="true">/</span>}
          {it.to ? <a href={it.to} className="font-semibold text-pine-ink">{it.label}</a> : <span>{it.label}</span>}
        </React.Fragment>
      ))}
    </nav>
  );
}

export function Empty({ title, children, action, icon = 'slides' }: { title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: any }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pine-soft text-pine-ink"><Icon name={icon} size={22} /></span>
      <h2 className="heading-3" style={{ font: 'inherit', fontWeight: 700, fontSize: 16 }}>{title}</h2>
      {children && <p className="body max-w-md text-muted">{children}</p>}
      {action}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 py-10 text-muted">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-pine" />
      <span className="body">{label}…</span>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error);
  return <div role="alert" className="rounded-md border border-line bg-offline-soft px-4 py-3 body text-offline-ink">{msg}</div>;
}

// ---------- dialog ----------
export function Dialog({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const ref = React.useRef<HTMLDivElement>(null);
  // Keep the latest onClose in a ref: callers pass inline arrows, and depending on it would re-run the effect (and steal focus) on every render.
  const closeRef = React.useRef(onClose);
  closeRef.current = onClose;
  React.useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => ref.current?.querySelector<HTMLElement>('input,textarea,select')?.focus() ?? ref.current?.focus(), 30);
    return () => { document.removeEventListener('keydown', onKey); clearTimeout(t); prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 sm:p-10" style={{ background: 'rgba(8, 20, 16, 0.55)' }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="w-full rounded-lg border border-line bg-raised shadow-2 outline-none" style={{ maxWidth: wide ? 760 : 520, boxShadow: 'var(--shadow-2)', background: 'var(--surface-raised)' }}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className="heading-2">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-sunk hover:text-ink"><Icon name="x" size={18} /></button>
        </div>
        <div className="flex flex-col gap-4 px-5 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function useConfirm() {
  const [state, setState] = React.useState<null | { title: string; body: React.ReactNode; confirm: string; danger?: boolean; resolve: (v: boolean) => void }>(null);
  const ask = React.useCallback((title: string, body: React.ReactNode, confirm = 'Confirm', danger = true) => new Promise<boolean>((resolve) => setState({ title, body, confirm, danger, resolve })), []);
  const node = state && (
    <Dialog open title={state.title} onClose={() => { state.resolve(false); setState(null); }}
      footer={<><Button onClick={() => { state.resolve(false); setState(null); }}>Cancel</Button><Button variant={state.danger ? 'danger' : 'primary'} onClick={() => { state.resolve(true); setState(null); }}>{state.confirm}</Button></>}>
      <div className="body text-muted">{state.body}</div>
    </Dialog>
  );
  return [ask, node] as const;
}

// ---------- toasts ----------
type Toast = { id: number; tone: 'live' | 'offline' | 'info'; text: string };
const ToastCtx = React.createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => React.useContext(ToastCtx);
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<Toast[]>([]);
  const push = React.useCallback((text: string, tone: Toast['tone'] = 'live') => {
    const id = Date.now() + Math.random();
    setItems((i) => [...i, { id, tone, text }]);
    setTimeout(() => setItems((i) => i.filter((t) => t.id !== id)), tone === 'offline' ? 7000 : 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} role="status" className="pointer-events-auto flex max-w-sm items-start gap-3 rounded-md border border-line bg-raised px-4 py-3 body" style={{ boxShadow: 'var(--shadow-2)', background: 'var(--surface-raised)' }}>
            <span className={t.tone === 'offline' ? 'text-offline-ink' : 'text-live-ink'}><Icon name={t.tone === 'offline' ? 'alert' : 'check'} size={18} /></span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- slides / assets ----------
export const STATUS_BADGE: Record<string, { tone: any; label: string }> = {
  live: { tone: 'live', label: 'Live' },
  paused: { tone: 'pending', label: 'Paused' },
  pending: { tone: 'pending', label: 'Pending' },
  editPending: { tone: 'pending', label: 'Edit pending' },
  draft: { tone: 'neutral', label: 'Draft' },
  archived: { tone: 'neutral', label: 'Archived' },
};
export function StatusBadges({ statuses }: { statuses: string[] }) {
  return <>{statuses.map((s) => <Badge key={s} tone={STATUS_BADGE[s]?.tone ?? 'neutral'}>{STATUS_BADGE[s]?.label ?? s}</Badge>)}</>;
}

export function Thumb({ asset, className = '', fit = 'cover', style }: { asset?: any; className?: string; fit?: 'cover' | 'contain'; style?: React.CSSProperties }) {
  const url = asset?.posterUrl ?? asset?.previewUrl;
  const icon = asset?.type === 'video' ? 'film' : asset?.type === 'stream' ? 'broadcast' : asset?.type === 'url' ? 'globe' : 'media';
  return (
    <div className={`relative overflow-hidden bg-sunk ${className}`} style={{ aspectRatio: '16 / 9', ...style }}>
      {url ? <img src={url} alt="" loading="lazy" className="h-full w-full" style={{ objectFit: fit }} /> : (
        <div className="flex h-full w-full items-center justify-center text-faint">{asset?.status === 'processing' ? <Spinner label="Processing" /> : icon === 'media' ? <Icon name="media" size={22} /> : <Ico name={icon} size={22} />}</div>
      )}
      {asset?.type === 'video' && url && <span className="absolute bottom-1.5 right-1.5 rounded-xs bg-black/70 px-1.5 py-0.5 mono text-white" style={{ fontSize: 11, lineHeight: '14px' }}>{asset.meta?.durationSec ? mmss(asset.meta.durationSec) : 'video'}</span>}
    </div>
  );
}
function mmss(s: number) { const m = Math.floor(s / 60); return `${m}:${String(Math.round(s % 60)).padStart(2, '0')}`; }

export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 body">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 cursor-pointer" style={{ accentColor: 'var(--pine)' }} />
      <span>{label}</span>
    </label>
  );
}

export function bytes(n?: number | null) {
  if (n == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export function useDebounced<T>(v: T, ms = 250) {
  const [d, setD] = React.useState(v);
  React.useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
