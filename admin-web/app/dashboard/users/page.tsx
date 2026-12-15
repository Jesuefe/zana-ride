'use client';
import { useEffect, useState } from 'react';
import { Search, Shield, ShieldOff, UserCheck, KeyRound, X } from 'lucide-react';
import { getUsers, updateUserStatus, resetUserPassword } from '../../../lib/api/admin';
import { PageHeader, StatusBadge, Avatar, TableCard, EmptyState } from '../../../components/ui';

const ROLE_BADGE: Record<string, string> = {
  CUSTOMER: 'bg-blue-100 text-blue-700',
  DRIVER: 'bg-green-100 text-green-700',
  MERCHANT: 'bg-purple-100 text-purple-700',
  ADMIN: 'bg-red-100 text-red-700',
  AGENT: 'bg-amber-100 text-amber-700',
};

export default function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [loading, setLoading] = useState(true);
  const [resetUser, setResetUser] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [resetError, setResetError] = useState('');

  const load = () => {
    setLoading(true);
    getUsers({ role: role || undefined, search: search || undefined }).then(u => { setUsers(u); setLoading(false); }).catch(() => setLoading(false));
  };

  useEffect(() => { load(); }, [role]);

  const handleStatus = async (id: string, status: string) => {
    await updateUserStatus(id, status);
    load();
  };

  const handleReset = async () => {
    if (!resetUser || newPassword.length < 6) return;
    setResetBusy(true);
    setResetError('');
    try {
      await resetUserPassword(resetUser.id, newPassword);
      setResetUser(null);
      setNewPassword('');
    } catch (e: any) {
      setResetError(e?.message || 'Could not reset this password.');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <>
      <div>
        <PageHeader eyebrow="People" title="Users" desc="Manage account access and sensitive recovery actions." />

        {resetUser && (
          <div className="mb-5 rounded-xl border-2 border-red-200 bg-red-50 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-red-700">Sensitive action</p>
                <h2 className="font-bold text-red-900 mt-1">Reset another user&apos;s password</h2>
                <p className="text-sm text-red-800 mt-1">
                  This changes the password immediately for {resetUser.firstName || ''} {resetUser.lastName || ''} ({resetUser.role}). The action is recorded in the admin audit log.
                </p>
              </div>
              <button onClick={() => { setResetUser(null); setNewPassword(''); setResetError(''); }} className="p-1 text-red-700"><X size={18} /></button>
            </div>
            <div className="mt-4 flex flex-col sm:flex-row gap-2">
              <input
                type="password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="Temporary/new password (6+ characters)"
                className="flex-1 border border-red-200 rounded-lg px-3 py-2 text-sm bg-white"
              />
              <button
                onClick={handleReset}
                disabled={resetBusy || newPassword.length < 6}
                className="bg-red-700 text-white font-bold px-4 py-2 rounded-lg text-sm disabled:opacity-40"
              >
                {resetBusy ? 'Resetting…' : 'Confirm password reset'}
              </button>
            </div>
            {resetError && <p className="text-xs text-red-700 mt-2">{resetError}</p>}
          </div>
        )}
        <div className="flex gap-2 mb-4 flex-wrap">
          <div className="flex min-w-48 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
            <Search size={15} className="text-gray-400" />
            <input value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && load()} placeholder="Search by name, phone, email…" className="text-sm flex-1 outline-none" />
          </div>
          <select value={role} onChange={e => setRole(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
            <option value="">All roles</option>
            {['CUSTOMER','DRIVER','MERCHANT','ADMIN','AGENT'].map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading users…</div>
          : users.length === 0 ? <EmptyState title="No users found" hint="Try a different search or role." />
          : <TableCard><table className="w-full text-sm">
            <thead><tr className="text-left">{['User', 'Email', 'Role', 'Status', ''].map(h => <th key={h} className="px-4 py-3 text-xs font-bold uppercase tracking-wide">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {users.map(u => (
                <tr key={u.id}>
                  <td className="px-4"><div className="flex items-center gap-3"><Avatar name={`${u.firstName || ''} ${u.lastName || ''}`} /><div><p className="font-bold text-slate-900">{u.firstName} {u.lastName}</p><p className="text-xs text-slate-500">{u.phone}</p></div></div></td>
                  <td className="px-4 text-slate-600">{u.email ?? '—'}</td>
                  <td className="px-4"><StatusBadge status="INFO" label={u.role} /></td>
                  <td className="px-4"><StatusBadge status={u.status} /></td>
                  <td className="px-4"><div className="flex justify-end gap-1.5">
                    {u.status !== 'ACTIVE' && <button onClick={() => handleStatus(u.id, 'ACTIVE')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"><UserCheck size={13} /> Activate</button>}
                    {u.status === 'ACTIVE' && <button onClick={() => handleStatus(u.id, 'SUSPENDED')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"><ShieldOff size={13} /> Suspend</button>}
                    {u.role !== 'ADMIN' && <button onClick={() => { setResetUser(u); setNewPassword(''); setResetError(''); }} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50"><KeyRound size={13} /> Reset password</button>}
                  </div></td>
                </tr>
              ))}
            </tbody></table></TableCard>}
      </div>
    </>
  );
}
