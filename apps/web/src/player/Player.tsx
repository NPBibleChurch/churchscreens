import * as React from 'react';
import { PLAYER_VERSION, PlayerEngine, type Snapshot } from './engine';
import { playingAt, upcoming, type Entry, type Playing } from './timeline';

// One engine per page. It is started once and never stopped, so React's double-mount in development cannot start a second one.
const engine = new PlayerEngine();
const FALLBACK_MS = 30_000;
const PINE900 = '#0C201B'; const CANDLE = '#E9A23B';
const FONT = "'Figtree Variable', system-ui, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, monospace";

/** The browser player: pair once, then play the schedule full screen. Opened at /player, no sign-in. */
const STACK_CSS = '.cs-player-stack > * { flex-shrink: 0; }';

export function PlayerPage() {
  const snap = React.useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [info, setInfo] = React.useState(false);
  const [cursorHidden, setCursorHidden] = React.useState(false);
  const [unlocked, setUnlocked] = React.useState(false);

  React.useEffect(() => { engine.start(); document.title = 'ChurchScreens player'; }, []);

  // Keep the screen awake while playing.
  React.useEffect(() => {
    let lock: any = null; let off = false;
    const ask = () => { (navigator as any).wakeLock?.request?.('screen').then((l: any) => { if (off) l.release(); else lock = l; }).catch(() => {}); };
    ask(); const vis = () => { if (document.visibilityState === 'visible') ask(); };
    document.addEventListener('visibilitychange', vis);
    return () => { off = true; document.removeEventListener('visibilitychange', vis); lock?.release?.(); };
  }, []);

  // Hide the pointer a few seconds after it stops moving; the first click or key press allows sound.
  React.useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const move = () => { setCursorHidden(false); clearTimeout(t); t = setTimeout(() => setCursorHidden(true), 3000); };
    const unlock = () => setUnlocked(true);
    const key = (e: KeyboardEvent) => {
      unlock();
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
      else if (e.key === 'i' || e.key === 'I') setInfo((v) => !v);
      else if (e.key === 'Escape') setInfo(false);
    };
    move();
    window.addEventListener('mousemove', move); window.addEventListener('pointerdown', unlock); window.addEventListener('keydown', key);
    return () => { clearTimeout(t); window.removeEventListener('mousemove', move); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', key); };
  }, []);

  return (
    <div onDoubleClick={toggleFullscreen} style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden', fontFamily: FONT, cursor: cursorHidden ? 'none' : 'default', color: '#fff' }}>
      <style>{STACK_CSS}</style>
      {snap.phase === 'running' && snap.manifest ? <Stage snap={snap} unlocked={unlocked} /> : snap.phase === 'pairing' ? <Pairing snap={snap} /> : <Centered title="Starting…" />}
      {Date.now() < snap.identifyUntil && snap.manifest && <Identify name={snap.manifest.screen.name} />}
      {info && <InfoPanel snap={snap} onClose={() => setInfo(false)} />}
      {snap.phase === 'running' && snap.manifest?.screen.audioEnabled && !unlocked && <Hint>Click or press a key once to turn on sound</Hint>}
    </div>
  );
}

function toggleFullscreen() { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); }

// ---------- what plays ----------

interface Layer { id: number; entry: Entry; offset: number }
let nextLayerId = 1;

function Stage({ snap, unlocked }: { snap: Snapshot; unlocked: boolean }) {
  const m = snap.manifest!;
  const [, setTick] = React.useState(0);
  React.useEffect(() => { const t = setInterval(() => setTick((n) => n + 1), 250); return () => clearInterval(t); }, []);
  const failedUntil = React.useRef(0);

  const p: Playing | null = playingAt(engine.now(), m.timeline.segments);
  const takeoverUrl = p?.segment.streamTakeover?.url ?? null;
  const streaming = !!takeoverUrl && Date.now() >= failedUntil.current;

  // The slides on screen: the newest on top, the previous one underneath while it fades in.
  const [layers, setLayers] = React.useState<Layer[]>([]);
  const lastKey = React.useRef('');
  const showing = p?.showing ?? '';
  React.useEffect(() => {
    if (showing === lastKey.current) return;
    lastKey.current = showing;
    if (!p) { setLayers([]); return; }
    setLayers((cur) => {
      const top = cur[cur.length - 1];
      // The same picture again (a one-slide loop) needs no new layer, so it never flickers.
      if (top && top.entry.kind !== 'video' && p.entry.kind !== 'video' && top.entry.rendition === p.entry.rendition) return cur;
      return [...cur.slice(-1), { id: nextLayerId++, entry: p.entry, offset: p.offsetSec }];
    });
    const t = setTimeout(() => setLayers((cur) => cur.slice(-1)), 800);
    return () => clearTimeout(t);
  }, [showing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report what is on screen, and get the next picture ready a moment before it is needed.
  React.useEffect(() => {
    if (streaming) engine.setNowPlaying({ title: 'Livestream', playlist: p?.segment.playlistName ?? null });
    else engine.setNowPlaying(p ? { slideId: p.entry.slideId, title: p.entry.title, playlist: p.segment.playlistName ?? null } : null);
  }, [p?.entry.slideId, p?.entry.title, streaming]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (!p || p.remainingSec > 3) return;
    const next = upcoming(p, m.timeline.segments);
    const url = next && next.kind !== 'video' ? engine.urlFor(next.rendition) : null;
    if (url) { const img = new Image(); img.src = url; }
  }, [Math.floor((p?.remainingSec ?? 99) / 2), showing]); // eslint-disable-line react-hooks/exhaustive-deps

  const audio = !!m.screen.audioEnabled && unlocked;
  return (
    <>
      {layers.map((l, i) => <Slide key={l.id} layer={l} fade={layers.length > 1 && i === layers.length - 1} audio={audio} />)}
      {streaming && <Stream url={takeoverUrl!} audio={audio} onFail={(why) => { failedUntil.current = Date.now() + FALLBACK_MS; engine.log(`Live stream failed (${why}); showing the playlist for 30 seconds`, 'warn'); }} />}
    </>
  );
}

function Slide({ layer, fade, audio }: { layer: Layer; fade: boolean; audio: boolean }) {
  const { entry } = layer;
  const src = engine.urlFor(entry.rendition);
  const ref = React.useRef<HTMLVideoElement>(null);
  const style: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: entry.fit === 'contain' ? 'contain' : 'cover', animation: fade ? 'cs-fade-in .6s ease both' : undefined, background: '#000' };
  if (!src) return null;
  if (entry.kind === 'video') {
    return <video ref={ref} src={src} autoPlay playsInline muted={!audio} preload="auto" style={style}
      onLoadedMetadata={(e) => { const v = e.currentTarget; if (layer.offset > 0.3 && layer.offset < (v.duration || Infinity)) v.currentTime = layer.offset; void v.play().catch(() => {}); }}
      onError={() => engine.log(`Video would not play: ${entry.title}`, 'warn')} />;
  }
  return <img src={src} alt="" draggable={false} decoding="async" style={style} onError={() => engine.log(`Picture would not load: ${entry.title}`, 'warn')} />;
}

/** A live stream (HLS). Safari plays it natively; other browsers use hls.js, loaded only when a stream is needed. */
function Stream({ url, audio, onFail }: { url: string; audio: boolean; onFail: (why: string) => void }) {
  const ref = React.useRef<HTMLVideoElement>(null);
  const [ready, setReady] = React.useState(false);
  const fail = React.useRef(onFail); fail.current = onFail;
  React.useEffect(() => {
    const v = ref.current!; let hls: any = null; let dead = false; let lastTime = -1; let lastMove = Date.now(); const started = Date.now();
    const bad = (why: string) => { if (!dead) { dead = true; fail.current(why); } };
    if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = url; void v.play().catch(() => {}); }
    else import('hls.js').then(({ default: Hls }) => {
      if (dead) return;
      if (!Hls.isSupported()) return bad('this browser cannot play streams');
      hls = new Hls({ lowLatencyMode: true });
      hls.on(Hls.Events.ERROR, (_: unknown, d: { fatal?: boolean; details?: string }) => { if (d.fatal) bad(d.details ?? 'stream error'); });
      hls.loadSource(url); hls.attachMedia(v); void v.play().catch(() => {});
    }).catch(() => bad('player could not load'));
    // A stream that never starts, or stops moving, counts as failed.
    const watch = setInterval(() => {
      if (v.currentTime !== lastTime) { lastTime = v.currentTime; lastMove = Date.now(); }
      if (lastTime <= 0 && Date.now() - started > 15_000) bad('it did not start');
      else if (Date.now() - lastMove > 10_000) bad('it stalled');
    }, 2000);
    return () => { dead = true; clearInterval(watch); hls?.destroy(); v.removeAttribute('src'); v.load(); };
  }, [url]);
  return <video ref={ref} playsInline autoPlay muted={!audio} onPlaying={() => setReady(true)} onError={() => fail.current('stream error')}
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000', opacity: ready ? 1 : 0 }} />;
}

// ---------- everything that is not a slide ----------

function Mark({ size = 72 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden><path d="M8 64V30a24 24 0 0 1 48 0v34z" fill="#1F6F5A" /><path d="M23 64V34a9 9 0 0 1 18 0v30z" fill={CANDLE} /></svg>;
}
function Backdrop({ children }: { children: React.ReactNode }) {
  return <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(ellipse at 50% 0%, #0C3C30 0%, ${PINE900} 60%)`, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '4vmin', gap: '2.4vmin', lineHeight: 1.15 }} className="cs-player-stack">{children}</div>;
}
function Centered({ title, sub }: { title: string; sub?: string }) {
  return <Backdrop><Mark /><div style={{ fontSize: '4.5vmin', fontWeight: 700 }}>{title}</div>{sub && <div style={{ fontSize: '2.4vmin', opacity: 0.7 }}>{sub}</div>}</Backdrop>;
}

function Pairing({ snap }: { snap: Snapshot }) {
  return (
    <Backdrop>
      <Mark size={90} />
      <div style={{ fontSize: '5vmin', fontWeight: 700 }}>Pair this screen</div>
      <div style={{ fontFamily: MONO, fontSize: '15vmin', fontWeight: 700, letterSpacing: '0.06em', color: CANDLE, minHeight: '18vmin' }}>{snap.code ?? '· · · · · ·'}</div>
      <div style={{ fontSize: '2.8vmin', opacity: 0.85, maxWidth: '80vw' }}>In ChurchScreens, open Screens → Pair a screen and enter this code.</div>
      {snap.codeError && <div style={{ fontSize: '2.4vmin', color: '#F4A59A' }}>{snap.codeError}</div>}
      <div style={{ fontFamily: MONO, fontSize: '2vmin', opacity: 0.45 }}>{location.origin}</div>
      <div style={{ fontSize: '1.9vmin', opacity: 0.4 }}>Press F for full screen</div>
    </Backdrop>
  );
}

function Identify({ name }: { name: string }) {
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#16594A', border: '0.6vmin solid #fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: CANDLE, color: '#1A1405', borderRadius: '4vmin', padding: '6vmin 9vmin', textAlign: 'center' }}>
        <div style={{ fontSize: '3vmin', letterSpacing: '0.2em', fontWeight: 700, opacity: 0.6 }}>THIS SCREEN IS</div>
        <div style={{ fontSize: '12vmin', fontWeight: 800, lineHeight: 1.05 }}>{name}</div>
      </div>
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <div style={{ position: 'absolute', left: '50%', bottom: '3vmin', transform: 'translateX(-50%)', background: 'rgba(12,32,27,.88)', padding: '1.2vmin 2.4vmin', borderRadius: 999, fontSize: '2vmin' }}>{children}</div>;
}

function InfoPanel({ snap, onClose }: { snap: Snapshot; onClose: () => void }) {
  const s = snap.manifest?.screen;
  const [confirm, setConfirm] = React.useState(false);
  const row = (k: string, v: React.ReactNode) => <><dt style={{ opacity: 0.55 }}>{k}</dt><dd style={{ margin: 0, fontWeight: 600, wordBreak: 'break-word' }}>{v}</dd></>;
  const btn: React.CSSProperties = { font: 'inherit', fontWeight: 600, padding: '8px 16px', borderRadius: 10, border: `1px solid ${CANDLE}`, background: '#25362F', color: '#fff', cursor: 'pointer' };
  return (
    <div style={{ position: 'absolute', right: 24, top: 24, width: 440, maxWidth: 'calc(100vw - 48px)', background: 'rgba(16,32,28,.96)', borderRadius: 18, padding: 24, boxShadow: '0 12px 40px rgba(0,0,0,.5)', fontSize: 16 }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginBottom: 14 }}>
        <Mark size={40} />
        <div><div style={{ fontSize: 24, fontWeight: 700 }}>{s?.name ?? 'ChurchScreens'}</div>{s?.orgName && <div style={{ opacity: 0.6 }}>{s.orgName}</div>}</div>
      </div>
      <dl style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '6px 12px', margin: '0 0 16px' }}>
        {row('Status', snap.online ? <span style={{ color: '#4CC59A' }}>Online</span> : <span style={{ color: '#E5604A' }}>Offline, playing saved schedule</span>)}
        {row('Server', location.origin)}
        {row('Now playing', snap.nowPlaying?.title ?? 'Nothing scheduled')}
        {row('Saved media', snap.cachingWorks ? (snap.downloading ? `Saving ${snap.downloading} more…` : 'Up to date') : 'Not saved (storage host blocks it)')}
        {row('Last checked', snap.lastSync ? new Date(snap.lastSync).toLocaleTimeString() : '—')}
        {row('Version', PLAYER_VERSION)}
      </dl>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button style={{ ...btn, background: CANDLE, color: '#1A1405' }} onClick={onClose}>Close</button>
        <button style={btn} onClick={() => { void engine.sync(true); onClose(); }}>Sync now</button>
        <button style={btn} onClick={toggleFullscreen}>Full screen</button>
        <button style={{ ...btn, borderColor: confirm ? '#E5604A' : CANDLE }} onClick={() => { if (confirm) { engine.unpair(); onClose(); } else setConfirm(true); }}>{confirm ? 'Really unpair?' : 'Unpair'}</button>
      </div>
      <div style={{ opacity: 0.45, fontSize: 13, marginTop: 14 }}>Press I to show or hide this panel · F for full screen</div>
    </div>
  );
}
