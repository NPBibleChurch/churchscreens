import * as React from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DateTime } from 'luxon';
import { Badge, Button, Card, SegmentedControl, TextField } from '../ds';
import { oapi } from '../lib/api';
import { useSession } from '../lib/session';
import { fromLocalInput, toLocalInput } from '../lib/time';
import { ErrorNote, PageHeader, Spinner } from '../ui';

const LEVELS: Record<string, string> = {
  screenOneTime: 'One-time schedule for this screen', groupOneTime: 'One-time schedule for its group', screenWeekly: 'Weekly schedule for this screen', groupWeekly: 'Weekly schedule for its group',
  screenDefault: 'This screen’s default playlist', orgDefault: 'The church’s default playlist', none: 'Nothing scheduled',
};
const SPEEDS = [{ value: '1', label: '1×' }, { value: '10', label: '10×' }, { value: '60', label: '60×' }];
const DAY = 86_400_000;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const HUES = [152, 38, 280, 200, 12, 95];

/** What a screen would show at any moment, drawn the way the player draws it (fit mode, crossfade, black when idle). */
export function ScreenPreviewPage() {
  const { id = '' } = useParams();
  const { org } = useSession();
  const tz = org?.timezone ?? 'UTC';
  const [at, setAt] = React.useState(() => Date.now());
  const [live, setLive] = React.useState(true);
  const [playing, setPlaying] = React.useState(true);
  const [speed, setSpeed] = React.useState('1');
  const stageRef = React.useRef<HTMLDivElement>(null);

  // The clock: follows real time in "live" mode, otherwise advances from wherever you put it (optionally sped up).
  React.useEffect(() => {
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now(); const dt = now - last; last = now;
      if (live) setAt(Date.now());
      else if (playing) setAt((a) => a + dt * Number(speed));
    }, 200);
    return () => clearInterval(t);
  }, [live, playing, speed]);

  // The server answers for a whole segment; only ask again when the clock leaves it.
  const [pv, setPv] = React.useState<any>(null);
  const [err, setErr] = React.useState<unknown>(null);
  const inFlight = React.useRef(false);
  React.useEffect(() => {
    if (pv && at >= Date.parse(pv.validFrom) && at < Date.parse(pv.validUntil)) return;
    if (inFlight.current) return;
    inFlight.current = true;
    oapi.get(`/screens/${id}/preview?at=${encodeURIComponent(new Date(at).toISOString())}`).then((r) => { setPv(r); setErr(null); }).catch(setErr).finally(() => { inFlight.current = false; });
  }, [at, pv, id]);

  // A 14-day bar of what's scheduled, for the scrubber.
  const barStart = React.useMemo(() => DateTime.now().setZone(tz).startOf('day').toMillis(), [tz]);
  const bar = useQuery<any>({ queryKey: ['o', org?.id, 'timeline-bar', id], queryFn: () => oapi.get(`/screens/${id}/timeline?from=${new Date(barStart).toISOString()}&to=${new Date(barStart + 14 * DAY).toISOString()}`), refetchInterval: 60_000 });

  const seg = pv?.segment && at >= Date.parse(pv.segment.from) && at < Date.parse(pv.segment.to) ? pv.segment : null;
  const pos = seg && seg.loopSec > 0 ? (((at - Date.parse(seg.from)) / 1000) % seg.loopSec) : 0;
  const idx = seg && seg.sequence.length ? Math.max(0, seg.sequence.findIndex((e: any) => pos >= e.startSec && pos < e.startSec + e.durationSec)) : -1;
  const entry = idx >= 0 ? seg.sequence[idx] : null;
  const inEntry = entry ? pos - entry.startSec : 0;

  // Crossfade: keep the previous slide underneath for a moment.
  const entryKey = entry ? `${seg.from}|${Math.floor((at - Date.parse(seg.from)) / 1000 / seg.loopSec)}|${entry.slideId}` : 'black';
  const [shown, setShown] = React.useState<{ key: string; entry: any } | null>(null);
  const [prev, setPrev] = React.useState<{ key: string; entry: any } | null>(null);
  React.useEffect(() => {
    if (shown?.key === entryKey) return;
    setPrev(shown); setShown({ key: entryKey, entry });
    const t = setTimeout(() => setPrev(null), 700);
    return () => clearTimeout(t);
  }, [entryKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const jump = (ms: number) => { setLive(false); setAt(ms); };
  const goEntry = (i: number) => {
    if (!seg) return;
    const n = seg.sequence.length; const k = ((i % n) + n) % n;
    const loopStart = Date.parse(seg.from) + Math.floor((at - Date.parse(seg.from)) / 1000 / seg.loopSec) * seg.loopSec * 1000;
    jump(loopStart + seg.sequence[k].startSec * 1000 + 50);
  };
  const now = DateTime.now().setZone(tz);
  const nextSunday = (h: number, m: number) => { let d = now.set({ hour: h, minute: m, second: 0, millisecond: 0 }); d = d.plus({ days: (7 - d.weekday) % 7 }); return d <= now ? d.plus({ days: 7 }) : d; };

  if (err && !pv) return <ErrorNote error={err} />;
  if (!pv) return <Spinner />;
  const res = pv.screen.resolution ?? { width: 1920, height: 1080 };
  const when = DateTime.fromMillis(at).setZone(tz);
  const hueFor = (g: any) => (g.level === 'none' || !g.playlistId ? null : HUES[[...g.playlistId].reduce((n: number, c: string) => n + c.charCodeAt(0), 0) % HUES.length]);

  return (
    <>
      <PageHeader title={`Preview: ${pv.screen.name}`} sub={<>What this screen would show, drawn from the same schedule the player gets. <Link to="/screens" className="underline">Back to Screens</Link></>}
        actions={<Button onClick={() => stageRef.current?.requestFullscreen?.()}>Full screen</Button>} />
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-col gap-4" style={{ flex: '2 1 560px' }}>
          <div ref={stageRef} data-testid="stage" className="relative w-full overflow-hidden rounded-lg bg-black" style={{ aspectRatio: `${res.width} / ${res.height}`, boxShadow: 'var(--shadow-2)' }}>
            {prev && <Layer key={prev.key + '-prev'} entry={prev.entry} playing={false} speed={1} offset={0} />}
            {shown && <Layer key={shown.key} entry={shown.entry} fade playing={playing} speed={Number(speed)} offset={shown.key === entryKey ? inEntry : 0} />}
            {!entry && <div className="absolute inset-0 flex items-center justify-center p-6 text-center" style={{ color: 'rgba(255,255,255,.55)' }}><span className="body">{seg ? 'This block has no slides in it right now. The screen shows black.' : 'Nothing is scheduled. The screen shows black.'}</span></div>}
            <div className="absolute left-3 top-3 flex gap-2">
              {live ? <Badge tone="live" dot>Live</Badge> : <Badge tone="pending">Preview · {when.toFormat('ccc, LLL d · h:mm:ss a')}</Badge>}
              {seg?.streamTakeover && <Badge tone="pending">Livestream takeover</Badge>}
            </div>
          </div>

          <Card>
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => { if (playing) { setPlaying(false); setLive(false); } else setPlaying(true); }}>{playing ? 'Pause' : 'Play'}</Button>
                <Button onClick={() => goEntry(idx - 1)} disabled={!entry}>Previous slide</Button>
                <Button onClick={() => goEntry(idx + 1)} disabled={!entry}>Next slide</Button>
                <span className="grow" />
                <SegmentedControl label="Speed" options={SPEEDS} value={speed} onChange={(v) => { setSpeed(v); if (v !== '1') { setLive(false); setPlaying(true); } }} />
                <Button variant={live ? 'secondary' : 'primary'} onClick={() => { setLive(true); setPlaying(true); setSpeed('1'); setAt(Date.now()); }}>{live ? 'Following now' : 'Back to now'}</Button>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div style={{ width: 240 }}><TextField label="Show me" type="datetime-local" value={toLocalInput(when.toUTC().toISO(), tz)} onChange={(e) => { const iso = fromLocalInput(e.target.value, tz); if (iso) jump(Date.parse(iso)); }} hint={`Time zone: ${tz.replace(/_/g, ' ')}`} /></div>
                <div className="flex flex-wrap gap-2 pb-6">
                  <Button size="sm" onClick={() => jump(nextSunday(9, 45).toMillis())}>Sunday 9:45 AM</Button>
                  <Button size="sm" onClick={() => jump(nextSunday(11, 0).toMillis())}>Sunday 11:00 AM</Button>
                  <Button size="sm" onClick={() => jump(now.plus({ days: 1 }).set({ hour: 9, minute: 0, second: 0, millisecond: 0 }).toMillis())}>Tomorrow 9 AM</Button>
                </div>
              </div>
              <div>
                <input type="range" aria-label="Time travel" className="w-full" min={barStart} max={barStart + 14 * DAY} step={60_000} value={Math.min(Math.max(at, barStart), barStart + 14 * DAY)} onChange={(e) => jump(Number(e.target.value))} />
                <div className="relative h-5 w-full overflow-hidden rounded-sm bg-sunk" aria-hidden>
                  {(bar.data?.segments ?? []).map((g: any, i: number) => {
                    const hue = hueFor(g); if (hue == null) return null;
                    const l = (Date.parse(g.from) - barStart) / (14 * DAY) * 100; const w = (Date.parse(g.to) - Date.parse(g.from)) / (14 * DAY) * 100;
                    return <div key={i} title={`${g.playlistName ?? ''} · ${DateTime.fromISO(g.from).setZone(tz).toFormat('ccc h:mm a')} – ${DateTime.fromISO(g.to).setZone(tz).toFormat('h:mm a')}`} className="absolute top-0 h-full" style={{ left: `${Math.max(0, l)}%`, width: `${Math.max(0.2, w)}%`, background: `hsl(${hue} 38% 48% / .75)` }} />;
                  })}
                  <div className="absolute top-0 h-full w-0.5 bg-ink" style={{ left: `${Math.min(100, Math.max(0, (at - barStart) / (14 * DAY) * 100))}%` }} />
                </div>
                <div className="caption mt-1 flex justify-between text-faint"><span>{DateTime.fromMillis(barStart).setZone(tz).toFormat('ccc LLL d')}</span><span>Next 14 days</span><span>{DateTime.fromMillis(barStart + 14 * DAY).setZone(tz).toFormat('ccc LLL d')}</span></div>
              </div>
            </div>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 300px' }}>
          <Card title="On screen">
            <dl className="grid gap-x-3 gap-y-2" style={{ gridTemplateColumns: '88px minmax(0,1fr)' }}>
              <dt className="caption text-faint">Slide</dt><dd className="body-strong">{entry ? entry.title : '—'}</dd>
              <dt className="caption text-faint">Playlist</dt><dd>{seg?.playlistName ?? '—'}</dd>
              <dt className="caption text-faint">Chosen by</dt><dd>{LEVELS[seg?.level ?? 'none']}{seg?.blockName ? ` · ${seg.blockName}` : ''}</dd>
              <dt className="caption text-faint">Position</dt><dd className="mono">{entry ? `${idx + 1} of ${seg.sequence.length} · ${mmss(inEntry)} / ${mmss(entry.durationSec)}` : '—'}</dd>
              <dt className="caption text-faint">Loop</dt><dd className="mono">{seg?.loopSec ? mmss(seg.loopSec) : '—'}</dd>
              <dt className="caption text-faint">Block</dt><dd className="mono">{seg ? `${DateTime.fromISO(seg.from).setZone(tz).toFormat('ccc h:mm a')} → ${DateTime.fromISO(seg.to).setZone(tz).toFormat('ccc h:mm a')}` : '—'}</dd>
              <dt className="caption text-faint">Output</dt><dd className="mono">{res.width}×{res.height} · {pv.screen.frameRate} fps{pv.screen.audioEnabled ? ' · audio on' : ''}</dd>
            </dl>
            {seg?.streamTakeover && <p className="caption mt-3 text-muted">This block plays the livestream when it is live and falls back to the playlist shown here. Streams aren’t played in the preview.</p>}
          </Card>
          <Card title="In this loop" flush>
            {!seg || !seg.sequence.length ? <p className="body px-5 py-4 text-muted">Nothing to play right now.</p> : (
              <ol className="cs-list">
                {seg.sequence.map((e: any, i: number) => (
                  <li key={i}>
                    <button type="button" onClick={() => goEntry(i)} className={`flex w-full items-center gap-3 px-5 py-2.5 text-left ${i === idx ? 'bg-pine-soft' : ''}`} aria-current={i === idx}>
                      <span className="mono w-5 text-faint">{i + 1}</span>
                      <span className="h-8 w-14 shrink-0 overflow-hidden rounded-sm bg-sunk" style={{ background: e.posterUrl ? `center / cover url(${e.posterUrl})` : undefined }} />
                      <span className="body-strong min-w-0 grow truncate">{e.title}</span><span className="mono text-faint">{e.durationSec}s</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

/** One slide drawn the way the player draws it: fit mode at the output size, video from the right frame. */
function Layer({ entry, fade, playing, speed, offset }: { entry: any | null; fade?: boolean; playing: boolean; speed: number; offset: number }) {
  const vref = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const v = vref.current; if (!v) return;
    if (playing && speed === 1) { if (Math.abs(v.currentTime - offset) > 1.5) v.currentTime = offset; v.play().catch(() => {}); } else { v.pause(); if (v.readyState > 0) v.currentTime = offset; }
  }, [playing, speed, offset, entry?.slideId]);
  if (!entry) return null;
  const style: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: entry.fit === 'contain' ? 'contain' : 'cover', animation: fade ? 'cs-fade-in .6s ease both' : undefined };
  if (entry.kind === 'video' && entry.mediaUrl) return <video ref={vref} src={entry.mediaUrl} poster={entry.posterUrl ?? undefined} muted playsInline preload="auto" style={style} />;
  const src = entry.mediaUrl ?? entry.posterUrl;
  return src ? <img src={src} alt="" draggable={false} style={style} /> : <div className="absolute inset-0 flex items-center justify-center" style={{ color: 'rgba(255,255,255,.6)', background: '#111' }}>{entry.title}</div>;
}
