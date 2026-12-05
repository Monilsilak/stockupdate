import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { ErrorBox, PageHeader, Spinner } from '../components/ui';
import { useToast } from '../components/Toast';
import { get, patch } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDate } from '../lib/format';
import type { TeamUser } from '../lib/types';

export default function Team() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const toast = useToast();
  const { data, error, isLoading, refetch } = useQuery({ queryKey: ['team'], queryFn: () => get<{ users: TeamUser[]; inviteCode: string }>('/users') });
  const m = useMutation({ mutationFn: (v: { id: string; body: object }) => patch(`/users/${v.id}`, v.body), onSuccess: () => qc.invalidateQueries({ queryKey: ['team'] }), onError: (e) => toast((e as Error).message, 'error') });
  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorBox error={error} retry={refetch} />;
  return (
    <>
      <PageHeader title="Team" sub="Staff register themselves with the invite code and join as STAFF." />
      <div className="card mb-4 flex flex-wrap items-center justify-between gap-2">
        <div><div className="text-xs font-semibold uppercase text-slate-500">Shop invite code</div><div className="font-mono text-lg font-bold">{data.inviteCode}</div></div>
        <button className="btn-ghost" onClick={() => { navigator.clipboard?.writeText(data.inviteCode); toast('Invite code copied'); }}><Copy size={16} /> Copy</button>
      </div>
      <div className="card overflow-x-auto !p-0"><table className="w-full"><thead><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Joined</th><th className="th">Active</th></tr></thead><tbody>
        {data.users.map((u) => (
          <tr key={u.id} className="border-t border-slate-100 dark:border-slate-800"><td className="td font-semibold">{u.name}{u.id === user?.id && ' (you)'}</td><td className="td">{u.email}</td>
            <td className="td"><select value={u.role} onChange={(e) => m.mutate({ id: u.id, body: { role: e.target.value } })} className="!w-28 !py-1.5"><option>OWNER</option><option>STAFF</option></select></td>
            <td className="td">{fmtDate(u.createdAt)}</td>
            <td className="td"><input type="checkbox" checked={u.active} disabled={u.id === user?.id} onChange={(e) => m.mutate({ id: u.id, body: { active: e.target.checked } })} aria-label={`${u.name} active`} /></td></tr>))}
      </tbody></table></div>
    </>
  );
}
