import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, StatCard } from '../ds';
import { useOrgQuery, useSession } from '../lib/session';
import { oapi, errMsg } from '../lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { Empty, ErrorNote, PageHeader, Spinner, useToast } from '../ui';
import { DateTime } from 'luxon';

export function DashboardPage() {
  const q = useOrgQuery<any>(['dashboard'], '/dashboard', { refetchInterval: 30_000 });
  const { org, can } = useSession();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const d = q.data;
  const tz = org?.timezone ?? 'UTC';
  const today = DateTime.now().setZone(tz).toFormat('cccc, LLLL d');
  const st = d.stats;
  const extend = async (id: string) => {
    try {
      const sl = await oapi.get(`/slides/${id}`);
      const endsAt = DateTime.fromISO(sl.window.endsAt).plus({ days: 7 }).toUTC().toISO();
      await oapi.patch(`/slides/${id}`, { window: { ...sl.window, endsAt } });
      toast(can('admin') ? 'Run window extended by a week.' : 'Extension submitted for approval.');
      qc.invalidateQueries({ queryKey: ['o'] });
    } catch (e) { toast(errMsg(e), 'offline'); }
  };
  return (
    <>
      <PageHeader title="Dashboard" sub={today}
        actions={can('editor') && <><Button icon="upload" onClick={() => nav('/media?upload=1')}>Upload media</Button><Button variant="primary" icon="plus" onClick={() => nav('/slides/new')}>New slide</Button></>} />
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
        <StatCard label="Screens online" value={`${st.screensOnline.online} of ${st.screensOnline.total}`} note={st.screensOnline.note} tone={st.screensOnline.online < st.screensOnline.total ? 'offline' : undefined} />
        <StatCard label="Waiting for approval" value={String(st.pending.count)} note={st.pending.note} tone={st.pending.count ? 'pending' : undefined} />
        <StatCard label="Live slides" value={String(st.liveSlides.count)} note={st.liveSlides.note} />
        <StatCard label="Expiring this week" value={String(st.expiring.count)} note={st.expiring.note} />
      </div>
      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0" style={{ flex: '2 1 520px' }}>
          <Card title="Screens" flush>
            {d.screens.length === 0 ? (
              <div className="p-5"><Empty icon="screens" title="No screens yet" action={can('admin') && <Button variant="primary" onClick={() => nav('/screens?pair=1')}>Pair a screen</Button>}>Install the Mac player, then enter the code it shows.</Empty></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="cs-table" style={{ minWidth: 620 }}>
                  <thead><tr><th>Screen</th><th>Status</th><th>Now playing</th><th>Playlist</th><th>Last seen</th></tr></thead>
                  <tbody>
                    {d.screens.map((s: any) => (
                      <tr key={s.id}>
                        <td><div className="body-strong">{s.name}</div><div className="caption text-faint">{s.client ?? 'Not connected yet'}</div></td>
                        <td><Badge tone={s.status === 'online' ? 'live' : (s.status === 'pairing' || s.status === 'unpaired') ? 'pending' : 'offline'} dot>{s.status === 'online' ? 'Online' : (s.status === 'pairing' || s.status === 'unpaired') ? 'Not paired' : 'Offline'}</Badge></td>
                        <td>{s.status === 'online' ? (s.nowPlaying ?? s.scheduledNow ?? '—') : '—'}</td>
                        <td className="text-muted">{s.playlist ?? '—'}</td>
                        <td className="mono whitespace-nowrap text-muted">{s.status === 'online' ? 'now' : (s.lastSeenText ?? '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-6" style={{ flex: '1 1 320px' }}>
          <Card title="Waiting for your approval" flush>
            {d.approvals.length === 0 ? <p className="body px-5 py-4 text-muted">Nothing is waiting. You’re all caught up.</p> : (
              <div className="cs-list">
                {d.approvals.map((a: any) => (
                  <div key={a.slideId} className="flex items-center gap-3 px-5 py-3">
                    <div className="h-8 w-14 shrink-0 overflow-hidden rounded-sm bg-pine-800" style={{ background: a.posterUrl ? `center / cover url(${a.posterUrl})` : 'var(--pine-800)' }} />
                    <div className="flex min-w-0 grow flex-col"><span className="body-strong truncate">{a.title}</span><span className="caption text-faint">{a.meta}</span></div>
                    {can('admin') && <Button size="sm" variant="ghost" href={`/slides/${a.slideId}`}>Review</Button>}
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="Expiring this week" flush>
            {d.expiringSlides.length === 0 ? <p className="body px-5 py-4 text-muted">No slides end in the next 7 days.</p> : (
              <div className="cs-list">
                {d.expiringSlides.map((e: any) => (
                  <div key={e.slideId} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="flex min-w-0 flex-col"><span className="body-strong truncate">{e.title}</span><span className="caption text-faint">{e.when}</span></div>
                    {can('editor') && <Button size="sm" onClick={() => extend(e.slideId)}>Extend</Button>}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
