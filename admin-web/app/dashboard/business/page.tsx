'use client';

import { useCallback, useEffect, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

type Member = { id: string; role: string; monthlyCap: number | null; active: boolean; user: { firstName?: string; lastName?: string; email?: string; phone?: string } };
type Invoice = { id: string; number: string; periodStart: string; rides: number; total: number; status: string; sentAt: string | null };
type Biz = { id: string; name: string; billingEmail: string; taxId: string | null; status: string; monthlyCap: number | null; members: Member[]; invoices: Invoice[] };
type Month = { month: string; rides: number; total: number };

const rwf = (n: number | null | undefined) => (n == null ? 'No limit' : `${Math.round(n).toLocaleString('en-US')} RWF`);
const month = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'Africa/Kigali' });

export default function BusinessPage() {
  const [list, setList] = useState<Biz[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [usage, setUsage] = useState<Record<string, Month>>({});
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ name: '', billingEmail: '', taxId: '', monthlyCap: '' });
  const [member, setMember] = useState({ identifier: '', role: 'RIDER', monthlyCap: '' });

  const load = useCallback(() => api.get<Biz[]>('/admin/business').then(setList).catch(() => setMsg('Could not load business accounts.')), []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!open || usage[open]) return;
    api.get<Month>(`/admin/business/${open}/rides?back=0`).then(m => setUsage(u => ({ ...u, [open]: m }))).catch(() => {});
  }, [open, usage]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg('');
    try { await fn(); setMsg(ok); await load(); } catch (e: any) { setMsg(e?.message ?? 'Something went wrong.'); }
  };

  return (
    <AdminShell>
      <div className="p-6 max-w-5xl">
        <h1 className="text-2xl font-black text-gray-900 mb-1">Business accounts</h1>
        <p className="text-sm text-gray-500 mb-6">Companies whose staff bill rides to the company. Drivers are paid at once; the company gets one invoice by email on the 1st of each month.</p>
        {msg && <p className="text-sm mb-4 bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5">{msg}</p>}

        <form
          className="bg-white rounded-2xl border border-gray-100 p-4 mb-6 grid md:grid-cols-5 gap-2"
          onSubmit={e => { e.preventDefault(); run(() => api.post('/admin/business', { ...form, monthlyCap: form.monthlyCap || null }), `${form.name} added.`).then(() => setForm({ name: '', billingEmail: '', taxId: '', monthlyCap: '' })); }}
        >
          <input required placeholder="Company name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
          <input required type="email" placeholder="Billing email" value={form.billingEmail} onChange={e => setForm({ ...form, billingEmail: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
          <input placeholder="TIN (optional)" value={form.taxId} onChange={e => setForm({ ...form, taxId: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
          <input inputMode="numeric" placeholder="Monthly limit, RWF (optional)" value={form.monthlyCap} onChange={e => setForm({ ...form, monthlyCap: e.target.value.replace(/\D/g, '') })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
          <button className="bg-gray-900 text-white rounded-xl text-sm font-bold py-2">Add company</button>
        </form>

        {list.length === 0 && <p className="text-sm text-gray-500">No business accounts yet. Add the first company above.</p>}

        <div className="space-y-3">
          {list.map(b => (
            <div key={b.id} className="bg-white rounded-2xl border border-gray-100">
              <button onClick={() => setOpen(open === b.id ? null : b.id)} className="w-full flex items-center justify-between px-4 py-3 text-left">
                <div>
                  <p className="font-bold text-gray-900">{b.name} {b.status !== 'ACTIVE' && <span className="ml-2 text-xs font-bold text-red-600">Suspended</span>}</p>
                  <p className="text-xs text-gray-500">{b.billingEmail} · {b.members.filter(m => m.active).length} people · limit {rwf(b.monthlyCap)}</p>
                </div>
                <span className="text-xs text-gray-400">{open === b.id ? 'Close' : 'Open'}</span>
              </button>

              {open === b.id && (
                <div className="border-t border-gray-100 p-4 space-y-5">
                  {usage[b.id] && <p className="text-sm text-gray-700">This month so far: <b>{usage[b.id].rides}</b> rides, <b>{rwf(usage[b.id].total)}</b>.</p>}

                  <div>
                    <h3 className="text-sm font-bold text-gray-900 mb-2">People</h3>
                    <table className="w-full text-sm">
                      <tbody>
                        {b.members.map(m => (
                          <tr key={m.id} className={`border-t border-gray-50 ${m.active ? '' : 'opacity-50'}`}>
                            <td className="py-2">{[m.user.firstName, m.user.lastName].filter(Boolean).join(' ') || m.user.email}<span className="block text-xs text-gray-400">{m.user.email ?? m.user.phone}</span></td>
                            <td className="py-2 text-xs">{m.role === 'MANAGER' ? 'Manager (sees all rides)' : 'Rider'}</td>
                            <td className="py-2 text-xs">{rwf(m.monthlyCap)}</td>
                            <td className="py-2 text-right">
                              <button onClick={() => run(() => api.patch(`/admin/business/members/${m.id}`, { active: !m.active }), m.active ? 'Removed.' : 'Restored.')} className="text-xs font-bold text-gray-600">{m.active ? 'Remove' : 'Restore'}</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <form
                      className="grid md:grid-cols-4 gap-2 mt-2"
                      onSubmit={e => { e.preventDefault(); run(() => api.post(`/admin/business/${b.id}/members`, { ...member, monthlyCap: member.monthlyCap || null }), 'Person added. They can now pick the company as payment.').then(() => setMember({ identifier: '', role: 'RIDER', monthlyCap: '' })); }}
                    >
                      <input required placeholder="Their Zana email or phone" value={member.identifier} onChange={e => setMember({ ...member, identifier: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                      <select value={member.role} onChange={e => setMember({ ...member, role: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm">
                        <option value="RIDER">Rider</option>
                        <option value="MANAGER">Manager</option>
                      </select>
                      <input inputMode="numeric" placeholder="Personal monthly limit (optional)" value={member.monthlyCap} onChange={e => setMember({ ...member, monthlyCap: e.target.value.replace(/\D/g, '') })} className="border border-gray-200 rounded-xl px-3 py-2 text-sm" />
                      <button className="bg-gray-900 text-white rounded-xl text-sm font-bold py-2">Add person</button>
                    </form>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h3 className="text-sm font-bold text-gray-900">Invoices</h3>
                      <button onClick={() => run(() => api.post(`/admin/business/${b.id}/invoice`, { back: 1, resend: true }), 'Last month\'s invoice emailed.')} className="text-xs font-bold text-emerald-700">Email last month&apos;s invoice now</button>
                    </div>
                    {b.invoices.length === 0 ? <p className="text-xs text-gray-500">No invoices yet. The first goes out on the 1st of next month.</p> : (
                      <table className="w-full text-sm">
                        <tbody>
                          {b.invoices.map(i => (
                            <tr key={i.id} className="border-t border-gray-50">
                              <td className="py-2 font-mono text-xs">{i.number}</td>
                              <td className="py-2">{month(i.periodStart)}</td>
                              <td className="py-2">{i.rides} rides</td>
                              <td className="py-2 font-bold">{rwf(i.total)}</td>
                              <td className="py-2 text-right">
                                <button onClick={() => run(() => api.patch(`/admin/business/invoices/${i.id}`, { paid: i.status !== 'PAID' }), 'Invoice updated.')} className={`text-xs font-bold ${i.status === 'PAID' ? 'text-emerald-700' : 'text-amber-700'}`}>
                                  {i.status === 'PAID' ? 'Paid' : 'Mark as paid'}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <button onClick={() => run(() => api.patch(`/admin/business/${b.id}`, { status: b.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }), b.status === 'ACTIVE' ? 'Account suspended. Staff can no longer bill rides to it.' : 'Account reactivated.')} className="text-xs font-bold text-red-600">
                    {b.status === 'ACTIVE' ? 'Suspend account' : 'Reactivate account'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </AdminShell>
  );
}
