import { hashOf, neededHashes, type Manifest } from './timeline';

export const PLAYER_VERSION = '0.1.0';
const KEY = 'cs-player';
const CACHE = 'cs-assets-v1';
const API = '/device/v1';

export type Phase = 'starting' | 'pairing' | 'connecting' | 'running';
export interface Snapshot {
  phase: Phase; code: string | null; codeError: string | null; manifest: Manifest | null; online: boolean;
  downloading: number; identifyUntil: number; generation: number; lastSync: number | null;
  nowPlaying: { slideId?: string; title?: string; playlist?: string | null } | null;
  /** False when the storage host refused a cross-origin read, so media cannot be saved for offline use (see the docs). */
  cachingWorks: boolean;
}
interface Stored { token?: string; nonce: string; manifest?: Manifest }

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, '0')).join('');
const rand = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const load = (): Stored => { try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (s?.nonce) return s; } catch { /* fresh */ } return { nonce: rand(16) }; };

/** Capabilities this browser can honestly promise. */
export function detectCapabilities(): string[] {
  const caps = ['video-h264'];
  const v = document.createElement('video');
  if (v.canPlayType('application/vnd.apple.mpegurl') || 'MediaSource' in window || 'ManagedMediaSource' in window) caps.push('hls');
  if (Math.max(screen.width, screen.height) * (devicePixelRatio || 1) >= 3840) caps.push('max4k');
  return caps;
}

/**
 * Everything the browser player does apart from drawing: pairing, syncing the manifest, keeping media in the Cache API,
 * the push socket, heartbeats and commands. The same protocol as the Mac and Android players.
 */
export class PlayerEngine {
  private stored = load();
  private snap: Snapshot = { phase: 'starting', code: null, codeError: null, manifest: null, online: true, downloading: 0, identifyUntil: 0, generation: 0, lastSync: null, nowPlaying: null, cachingWorks: true };
  private subs = new Set<() => void>();
  private alive = false;
  private clockOffset = 0;
  private urls = new Map<string, string>();
  private logs: { at: string; level: string; message: string }[] = [];
  private sentLogs = 0;
  private dl: AbortController | null = null;
  private socket: WebSocket | null = null;
  private caps = detectCapabilities();
  private kicks = new Set<() => void>();
  /** A sleep that ends early when the player unpairs, so the loops notice straight away. */
  private nap(ms: number) { return new Promise<void>((res) => { const done = () => { clearTimeout(t); this.kicks.delete(done); res(); }; const t = setTimeout(done, ms); this.kicks.add(done); }); }

  subscribe = (fn: () => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  getSnapshot = () => this.snap;
  private patch(p: Partial<Snapshot>) { this.snap = { ...this.snap, ...p }; this.subs.forEach((f) => f()); }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.stored)); } catch { /* storage full or blocked */ } }

  /** The server's idea of "now", so a wrong clock on the machine does not move the schedule. */
  now() { return Date.now() + this.clockOffset; }
  log(message: string, level = 'info') {
    this.logs.push({ at: new Date().toISOString(), level, message });
    if (this.logs.length > 300) { this.logs.shift(); this.sentLogs = Math.max(0, this.sentLogs - 1); }
  }
  setNowPlaying(np: Snapshot['nowPlaying']) { const a = this.snap.nowPlaying; if (a?.slideId !== np?.slideId || a?.title !== np?.title) this.patch({ nowPlaying: np }); }
  /** A URL the page can show: the saved copy if there is one, else the server (or its storage host) directly. */
  urlFor(rendition: string | null | undefined): string | null {
    const sha = hashOf(rendition); if (!sha) return null;
    const saved = this.urls.get(sha); if (saved) return saved;
    const a = this.snap.manifest?.assets.find((x) => x.sha256 === sha); if (!a) return null;
    return this.assetUrl(a.url, sha);
  }
  /** The manifest's URLs are built from the server's public address; use the address this page was loaded from instead. */
  private assetUrl(url: string, sha: string) { try { return `${location.origin}${API}/assets/${sha}${new URL(url).search}`; } catch { return url; } }

  start() {
    if (this.alive) return; this.alive = true;
    this.log(`Browser player ${PLAYER_VERSION} starting`);
    navigator.storage?.persist?.().catch(() => {});
    if (this.stored.manifest) { this.applyManifest(this.stored.manifest, false); this.log('Loaded saved schedule'); }
    void this.run();
  }
  stop() { this.alive = false; this.dl?.abort(); this.socket?.close(); }

  private get token() { return this.stored.token; }
  private call(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);
    return fetch(`${API}${path}`, { ...init, headers });
  }

  unpair(reason?: string) {
    this.log(`Unpaired${reason ? `: ${reason}` : ''}`);
    this.stored = { nonce: rand(16) }; this.save();
    this.dl?.abort(); this.socket?.close(); [...this.kicks].forEach((k) => k());
    caches.delete(CACHE).catch(() => {}); this.urls.forEach((u) => URL.revokeObjectURL(u)); this.urls.clear();
    this.patch({ manifest: null, phase: 'pairing', code: null, generation: this.snap.generation + 1 });
  }

  private async run() {
    await this.prepareSaved();
    while (this.alive) {
      const tok = this.token;
      if (!tok) { await this.pair(); continue; }
      this.patch({ phase: this.snap.manifest ? 'running' : 'connecting' });
      void this.heartbeatLoop(tok); void this.socketLoop(tok);
      await this.syncLoop(tok);
    }
  }

  private async pair() {
    this.patch({ phase: 'pairing', manifest: null });
    while (this.alive && !this.token) {
      try {
        const model = (navigator.userAgent.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/)?.[0] ?? 'Browser').replace('/', ' ');
        const r = await fetch(`${API}/pair/start`, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ platform: 'browser', model, nonce: this.stored.nonce, agentVersion: PLAYER_VERSION, capabilities: this.caps }) });
        if (!r.ok) throw new Error(String(r.status));
        const { code } = await r.json(); this.patch({ code, codeError: null }); this.log(`Pairing code ${code}`);
        for (;;) {
          await sleep(3000); if (!this.alive) return;
          const p = await fetch(`${API}/pair/poll?nonce=${encodeURIComponent(this.stored.nonce)}`);
          if (p.status === 202) continue;
          if (p.status === 410) { this.stored.nonce = rand(16); this.save(); break; }
          if (p.ok) { const j = await p.json(); this.stored.token = j.token; this.save(); this.log('Paired'); return; }
          throw new Error(String(p.status));
        }
      } catch { this.patch({ codeError: 'Can’t reach the server. Retrying…' }); await sleep(5000); }
    }
  }

  async sync(force = false) {
    if (!this.token) return;
    try {
      const headers: Record<string, string> = { 'X-Client-Capabilities': this.caps.join(',') };
      const etag = this.stored.manifest?.etag; if (etag && !force) headers['If-None-Match'] = `"${etag}"`;
      const r = await this.call('/manifest', { headers });
      if (r.status === 401) { this.unpair('removed on the server'); return; }
      if (r.status === 304) { this.patch({ online: true, lastSync: Date.now() }); return; }
      if (!r.ok) throw new Error(String(r.status));
      const m: Manifest = await r.json();
      this.stored.manifest = m; this.save(); this.applyManifest(m, true);
    } catch (e) {
      if (this.snap.online) this.log(`Sync failed: ${(e as Error).message}`, 'warn');
      this.patch({ online: false });
    }
  }
  private async syncLoop(tok: string) {
    let wait = 0;
    while (this.alive && this.token === tok) {
      const before = this.snap.online; await this.sync();
      wait = this.snap.online ? 60_000 : Math.min(60_000, (wait || 2000) * 2);
      if (!before && this.snap.online) this.log('Back online');
      await this.nap(wait);
    }
  }

  private applyManifest(m: Manifest, online: boolean) {
    const server = Date.parse(m.serverTime); if (online && !Number.isNaN(server)) this.clockOffset = server - Date.now();
    const changed = this.snap.manifest?.etag !== m.etag;
    this.patch({ manifest: m, phase: 'running', online: online ? true : this.snap.online, lastSync: online ? Date.now() : this.snap.lastSync });
    if (changed) { this.log(`Schedule updated (${m.timeline.segments.length} blocks)`); void this.download(m); }
  }

  // --- Media in the Cache API ---
  private async prepareSaved() {
    try {
      const c = await caches.open(CACHE);
      for (const req of await c.keys()) {
        const sha = req.url.split('/').pop()!; const res = await c.match(req);
        if (res && !this.urls.has(sha)) this.urls.set(sha, URL.createObjectURL(await res.blob()));
      }
    } catch { /* no Cache API (private window): the network is used */ }
  }
  private async download(m: Manifest) {
    this.dl?.abort(); const ctl = new AbortController(); this.dl = ctl;
    let c: Cache;
    try { c = await caches.open(CACHE); } catch { this.patch({ cachingWorks: false }); return; }
    const want = new Set(m.assets.map((a) => a.sha256));
    for (const req of await c.keys()) {
      const sha = req.url.split('/').pop()!;
      if (!want.has(sha)) { await c.delete(req); const u = this.urls.get(sha); if (u) { URL.revokeObjectURL(u); this.urls.delete(sha); } }
    }
    const order = neededHashes(this.now(), 7 * 24 * 3600_000, m.timeline.segments);
    const rest = m.assets.map((a) => a.sha256).filter((h) => !order.includes(h));
    const todo = [...order, ...rest].filter((h) => want.has(h) && !this.urls.has(h));
    this.patch({ downloading: todo.length });
    let failures = 0;
    for (const sha of todo) {
      if (ctl.signal.aborted) return;
      const a = m.assets.find((x) => x.sha256 === sha)!;
      try {
        const r = await fetch(this.assetUrl(a.url, sha), { signal: ctl.signal, headers: this.token ? { Authorization: `Bearer ${this.token}` } : {} });
        if (!r.ok) throw new Error(String(r.status));
        const blob = await r.blob();
        if (a.bytes && blob.size !== a.bytes) throw new Error('size mismatch');
        if (a.bytes <= 64 * 1024 * 1024 && hex(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())) !== sha) throw new Error('checksum mismatch');
        await c.put(new Request(`${location.origin}/__asset/${sha}`), new Response(blob, { headers: { 'content-type': a.mime } }));
        this.urls.set(sha, URL.createObjectURL(blob));
        this.log(`Saved ${sha.slice(0, 8)} (${Math.round(a.bytes / 1024)} KB)`);
      } catch (e) {
        if (ctl.signal.aborted) return;
        failures++; this.log(`Couldn't save ${sha.slice(0, 8)}: ${(e as Error).message}`, 'warn');
        // A TypeError from fetch is almost always the storage host refusing a cross-origin read (no CORS). The page can still show it online.
        if (e instanceof TypeError) this.patch({ cachingWorks: false });
      }
      this.patch({ downloading: Math.max(0, this.snap.downloading - 1) });
    }
    this.patch({ downloading: 0 });
    if (failures) setTimeout(() => { if (this.alive && this.dl === ctl) void this.download(m); }, 60_000);
  }

  // --- Heartbeat, logs, socket ---
  private async heartbeatLoop(tok: string) {
    while (this.alive && this.token === tok) {
      try {
        const est = await navigator.storage?.estimate?.().catch(() => null);
        const np = this.snap.nowPlaying;
        const r = await this.call('/heartbeat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
          agentVersion: PLAYER_VERSION, capabilities: this.caps, nowPlaying: np ? { slideId: np.slideId, title: np.title, playlist: np.playlist ?? null } : null,
          cache: { usedBytes: est?.usage ?? 0, freeBytes: Math.max(0, (est?.quota ?? 0) - (est?.usage ?? 0)) }, etag: this.stored.manifest?.etag,
          health: { platform: navigator.platform || 'Browser', device: navigator.userAgent.slice(0, 80),
            resolution: `${Math.round(innerWidth * devicePixelRatio)}x${Math.round(innerHeight * devicePixelRatio)}`,
            outputs: `Browser ${innerWidth}×${innerHeight}`, downloading: this.snap.downloading, online: this.snap.online },
        }) });
        if (r.status === 401) { this.unpair('removed on the server'); return; }
        const fresh = this.logs.slice(this.sentLogs);
        if (fresh.length) {
          const lr = await this.call('/logs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entries: fresh }) });
          if (lr.ok) this.sentLogs += fresh.length;
        }
      } catch { /* offline; the sync loop reports it */ }
      await this.nap(30_000);
    }
  }
  private async socketLoop(tok: string) {
    let wait = 1000;
    while (this.alive && this.token === tok) {
      await new Promise<void>((resolve) => {
        const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${API}/socket?token=${encodeURIComponent(tok)}`);
        this.socket = ws; let opened = false;
        ws.onopen = () => { opened = true; wait = 1000; };
        ws.onmessage = (ev) => { try { void this.handle(JSON.parse(ev.data)); } catch { /* ignore */ } };
        ws.onclose = () => { if (!opened) wait = Math.min(30_000, wait * 2); resolve(); };
        ws.onerror = () => ws.close();
      });
      if (!this.alive || this.token !== tok) return;
      await this.nap(wait);
    }
  }
  private async handle(m: { type: string; id?: string; command?: string; serverTime?: string }) {
    if (m.type === 'hello' && m.serverTime) this.clockOffset = Date.parse(m.serverTime) - Date.now();
    else if (m.type === 'manifest.changed') await this.sync();
    else if (m.type === 'revoked') this.unpair('removed on the server');
    else if (m.type === 'command' && m.id) {
      this.log(`Command: ${m.command}`);
      await this.call(`/commands/${m.id}/ack`, { method: 'POST' }).catch(() => {});
      if (m.command === 'identify') this.patch({ identifyUntil: Date.now() + 8000 });
      else if (m.command === 'reload') { await this.sync(true); this.patch({ generation: this.snap.generation + 1 }); }
      else if (m.command === 'reboot') setTimeout(() => location.reload(), 300);
    }
  }
}
