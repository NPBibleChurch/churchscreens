import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { Badge, Button, Card, TextField } from '../ds';
import { bytes, Dialog, Empty, ErrorNote, PageHeader, Spinner, useToast } from '../ui';
import { api, errMsg } from '../lib/api';
import { useSession } from '../lib/session';

/** Multi-tenant instance console: every organization on this server. */
export function AdminPage() {
  const { me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery<any[]>({ queryKey: ['admin-orgs'], queryFn: () => api.get('/admin/orgs'), enabled: me.instanceAdmin });
  const patch = async (id: string, body: any, ok: string) => { try { await api.patch(`/admin/orgs/${id}`, body); toast(ok); qc.invalidateQueries({ queryKey: ['admin-orgs'] }); } catch (e) { toast(errMsg(e), 'offline'); } };
  const [lim, setLim] = React.useState<any>(null);
  const [gb, setGb] = React.useState('');
  const [scr, setScr] = React.useState('');
  const editLimits = (o: any) => { setLim(o); setGb(o.quotas?.storageBytes != null ? String(+(o.quotas.storageBytes / 1e9).toFixed(2)) : ''); setScr(o.quotas?.screens != null ? String(o.quotas.screens) : ''); };
  if (!me.instanceAdmin) return <Empty icon="settings" title="Instance admins only">Ask the person who runs this server to add your email to INSTANCE_ADMIN_EMAILS.</Empty>;
  return (
    <>
      <PageHeader title="Instance" sub="Every organization on this server." />
      {q.isLoading ? <Spinner /> : q.isError ? <ErrorNote error={q.error} /> : (
        <Card title="Organizations" flush>
          <div className="overflow-x-auto"><table className="cs-table" style={{ minWidth: 640 }}>
            <thead><tr><th>Organization</th><th>Members</th><th>Screens</th><th>Storage</th><th>Limits</th><th>Status</th><th /></tr></thead>
            <tbody>{q.data!.map((o) => (
              <tr key={o.id}><td><div className="body-strong">{o.name}</div><div className="caption mono text-faint">{o.slug}</div></td><td>{o.members}</td><td>{o.screens}</td><td className="text-muted">{bytes(o.storageBytes)}</td><td className="caption text-muted">{o.quotas?.storageBytes != null ? bytes(o.quotas.storageBytes) : 'No storage limit'} · {o.quotas?.screens != null ? `${o.quotas.screens} screens` : 'No screen limit'}</td>
                <td>{o.suspended ? <Badge tone="offline">Suspended</Badge> : <Badge tone="live" dot>Active</Badge>}</td>
                <td className="text-right whitespace-nowrap"><Button size="sm" onClick={() => editLimits(o)}>Limits</Button> <Button size="sm" variant={o.suspended ? 'secondary' : 'danger'} onClick={() => patch(o.id, { suspended: !o.suspended }, o.suspended ? 'Reactivated.' : 'Suspended.')}>{o.suspended ? 'Reactivate' : 'Suspend'}</Button></td></tr>
            ))}</tbody></table></div>
        </Card>
      )}
      <Dialog open={!!lim} onClose={() => setLim(null)} title={`Limits for ${lim?.name ?? ''}`}
        footer={<><Button onClick={() => setLim(null)}>Cancel</Button><Button variant="primary" onClick={async () => {
          const storageBytes = gb.trim() === '' ? null : Math.round(parseFloat(gb) * 1e9); const screens = scr.trim() === '' ? null : parseInt(scr, 10);
          if ((storageBytes !== null && !(storageBytes >= 0)) || (screens !== null && !(screens >= 0))) { toast('Enter a number, or leave a field empty for no limit.', 'offline'); return; }
          await patch(lim.id, { storageBytes, screens }, 'Limits saved.'); setLim(null);
        }}>Save limits</Button></>}>
        <div className="flex flex-col gap-4">
          <TextField label="Storage limit (GB)" inputMode="decimal" value={gb} onChange={(e) => setGb(e.target.value)} hint="Leave empty for no limit." />
          <TextField label="Screen limit" inputMode="numeric" value={scr} onChange={(e) => setScr(e.target.value)} hint="Leave empty for no limit." />
        </div>
      </Dialog>
    </>
  );
}
