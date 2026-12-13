'use client';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';
import { Access, accessFor, secondary } from './ui';
import { Catalogue, Inventory, Merchants, Money, Overview, Requests } from './tabs';

const TABS = ['Overview', 'Requests', 'Inventory', 'Catalogue', 'Merchants', 'Money'] as const;
type Tab = (typeof TABS)[number];

const PATHS: Record<Tab, string> = {
  Overview: '/admin/packaging/overview',
  Requests: '/admin/packaging/requests',
  Inventory: '/admin/packaging/inventory',
  Catalogue: '/admin/packaging/catalogue',
  Merchants: '/admin/packaging/merchants',
  Money: '/admin/packaging/report',
};

export default function PackagingPage() {
  const [tab, setTab] = useState<Tab>('Overview');
  const [access, setAccess] = useState<Access | null>(null);
  const [data, setData] = useState<{ tab: Tab; value: any } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [me, first, transactions] = await Promise.all([
        api.get<any>('/admin/me'),
        api.get<any>(PATHS[tab]),
        tab === 'Money' ? api.get<any[]>('/admin/packaging/transactions') : Promise.resolve(null),
      ]);
      const value = tab === 'Money' ? { report: first, transactions } : first;
      setAccess(accessFor(me));
      setData({ tab, value });
    } catch (e: any) {
      setData(null);
      setError(e?.message || 'Could not load packaging');
    }
  }, [tab]);

  useEffect(() => { load(); }, [load]);

  const ready = access && data && data.tab === tab;

  return (
    <AdminShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">Packaging</h1>
            <p className="mt-1 text-sm text-slate-500">Zana supplies restaurants; retail stores supply their own.</p>
          </div>
          <button className={secondary} onClick={load} aria-label="Refresh"><RefreshCw size={15} /></button>
        </div>
        <div className="flex gap-1 overflow-x-auto border-b border-slate-200">
          {TABS.map((name) => (
            <button key={name} onClick={() => setTab(name)}
              className={`border-b-2 px-4 py-2 text-sm font-semibold ${tab === name ? 'border-[#008F77] text-[#008F77]' : 'border-transparent text-slate-500'}`}>
              {name}
            </button>
          ))}
        </div>
        {error && <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
        {!ready && !error && <p className="text-sm text-slate-400">Loading…</p>}
        {ready && tab === 'Overview' && <Overview data={data.value} />}
        {ready && tab === 'Requests' && <Requests requests={data.value} access={access} reload={load} />}
        {ready && tab === 'Inventory' && <Inventory items={data.value} access={access} reload={load} />}
        {ready && tab === 'Catalogue' && <Catalogue items={data.value} access={access} reload={load} />}
        {ready && tab === 'Merchants' && <Merchants merchants={data.value} access={access} reload={load} />}
        {ready && tab === 'Money' && <Money data={data.value} access={access} reload={load} />}
      </div>
    </AdminShell>
  );
}
