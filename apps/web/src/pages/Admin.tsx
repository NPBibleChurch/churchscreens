import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, Card } from '../ds';
import { bytes, Empty, ErrorNote, PageHeader, Spinner, useToast } from '../ui';
import { api, errMsg } from '../lib/api';
import { useSession } from '../lib/session';

/** Multi-tenant instance console: every organization on this server. */
export function AdminPage() {
  const { me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery<any[]>({ queryKey: ['admin-orgs'], queryFn: () => api.get('/admin/orgs'), enabled: me.instanceAdmin });
  const patch = async (id: string, body: any, ok: string) => { try { await api.patch(`/admin/orgs/${id}`, body); toast(ok); qc.invalidateQueries({ queryKey: ['admin-orgs'] }); } catch (e) { toast(errMsg(e), 'offline'); } };
  if (!me.instanceAdmin) return <Empty icon="settings" title="Instance admins only">Ask the person who runs this server to add your email to INSTANCE_ADMINS.</Empty>;
  return (
    <>
      <PageHeader title="Instance" sub="Every organization on this server." />
      {q.isLoading ? <Spinner /> : q.isError ? <ErrorNote error={q.error} /> : (
        <Card title="Organizations" flush>
          <div className="overflow-x-auto"><table className="cs-table" style={{ minWidth: 640 }}>
            <thead><tr><th>Organization</th><th>Members</th><th>Screens</th><th>Storage</th><th>Status</th><th /></tr></thead>
            <tbody>{q.data!.map((o) => (
              <tr key={o.id}><td><div className="body-strong">{o.name}</div><div className="caption mono text-faint">{o.slug}</div></td><td>{o.members}</td><td>{o.screens}</td><td className="text-muted">{bytes(o.storageBytes)}</td>
                <td>{o.suspended ? <Badge tone="offline">Suspended</Badge> : <Badge tone="live" dot>Active</Badge>}</td>
                <td className="text-right"><Button size="sm" variant={o.suspended ? 'secondary' : 'danger'} onClick={() => patch(o.id, { suspended: !o.suspended }, o.suspended ? 'Reactivated.' : 'Suspended.')}>{o.suspended ? 'Reactivate' : 'Suspend'}</Button></td></tr>
            ))}</tbody></table></div>
        </Card>
      )}
    </>
  );
}
