'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pause, RefreshCw, Download } from 'lucide-react';
import { PageHeader, StatusTabs, StatusBadge, SearchBox } from '../../../components/ui';
import { getMerchants, approveMerchant, suspendMerchant, verifyMerchantLocation, unverifyMerchantLocation, setMerchantType } from '../../../lib/api/admin';

export default function MerchantsPage() {
  const router = useRouter();
  const [merchants, setMerchants] = useState<any[]>([]);
  const [filter, setFilter] = useState('PENDING');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const data = await getMerchants();
      setMerchants(data);
    } catch (e: any) {
      // The file already has a toast mechanism for action failures below —
      // this load failure was the one path that never used it, so a broken
      // fetch looked identical to "no merchants match this filter".
      setToast(e?.message ?? 'Could not load merchants. Pull to refresh.');
      setTimeout(() => setToast(''), 3000);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const act = async (id: string, fn: () => Promise<any>, msg: string) => {
    setActing(id);
    try {
      await fn();
      setToast(msg);
      setTimeout(() => setToast(''), 3000);
      // Reload all merchants so status change is visible
      const data = await getMerchants();
      setMerchants(data);
    } catch (e: any) {
      setToast(e.message ?? 'Action failed');
      setTimeout(() => setToast(''), 3000);
    } finally { setActing(null); }
  };

  const counts = {
    all: merchants.length,
    PENDING: merchants.filter(m => m.status === 'PENDING').length,
    APPROVED: merchants.filter(m => m.status === 'APPROVED').length,
    SUSPENDED: merchants.filter(m => m.status === 'SUSPENDED').length,
    REJECTED: merchants.filter(m => m.status === 'REJECTED').length,
  };

  const visible = merchants.filter(m => (!filter || m.status === filter) && (!q.trim() || [m.businessName, m.user?.firstName, m.user?.lastName, m.user?.phone, m.user?.email].some((v: any) => String(v || '').toLowerCase().includes(q.trim().toLowerCase()))));

  return (
    <>
      <div className="relative">
        {/* Toast */}
        {toast && (
          <div className="fixed top-4 right-4 z-50 bg-gray-900 text-white text-sm font-semibold px-4 py-3 rounded-xl shadow-lg">
            {toast}
          </div>
        )}

        <PageHeader eyebrow="People" title="Merchants" desc="Approve new restaurants and shops, verify their location and manage their accounts."
          actions={<>
            <SearchBox value={q} onChange={setQ} placeholder="Business, owner or phone" />
            <button onClick={load} aria-label="Refresh" className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={16} /></button>
            <a href="https://zana.ajumalink.com/api/v1/downloads/merchant.apk" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"><Download size={14} /> Merchant APK</a>
          </>} />
        <StatusTabs value={filter} onChange={setFilter} tabs={[
          { key: 'PENDING', label: 'Pending approval', count: counts.PENDING, tone: 'amber' },
          { key: 'APPROVED', label: 'Approved', count: counts.APPROVED, tone: 'green' },
          { key: 'SUSPENDED', label: 'Suspended', count: counts.SUSPENDED },
          { key: 'REJECTED', label: 'Rejected', count: counts.REJECTED, tone: 'red' },
          { key: '', label: 'All', count: counts.all },
        ]} />

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-6 h-6 border-2 border-zana-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : visible.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center shadow-sm">
            <p className="text-gray-400">No merchants found</p>
          </div>
        ) : (
          <div className="space-y-3">
            {visible.map(m => (
              <div key={m.id} className="bg-white rounded-2xl shadow-sm p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="font-bold text-gray-900">{m.businessName}</p>
                      <StatusBadge status={m.status} />
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700">
                        {m.category}
                      </span>
                    </div>
                    <p className="text-sm text-gray-600">
                      {m.user?.firstName} {m.user?.lastName}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {m.user?.phone} · {m.user?.email}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {m._count?.products ?? m.products?.length ?? 0} product{(m._count?.products ?? m.products?.length ?? 0) !== 1 ? 's' : ''}
                      {m.branch ? ` · ${m.branch}` : ''}
                    </p>
                    <p className="text-xs mt-0.5 text-gray-400">
                      {m.businessLat != null ? `📍 ${Number(m.businessLat).toFixed(5)}, ${Number(m.businessLng).toFixed(5)}` : '📍 No location set'} · {m.locationStatus === 'VERIFIED' ? 'verified' : m.locationStatus === 'PENDING_VERIFICATION' ? 'waiting for verification' : 'not set'}
                    </p>
                  </div>

                  {/* Application review and account actions */}
                  <div className="flex flex-col gap-2 shrink-0">
                    <button onClick={() => router.push('/dashboard/merchants/view?id=' + encodeURIComponent(m.id))} className="rounded-xl bg-zana-primary px-4 py-2.5 text-xs font-bold text-white">Open merchant</button>
                    <button onClick={() => router.push('/dashboard/merchant-review?id=' + encodeURIComponent(m.id))} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-zana-primary">Review application</button>
                    {m.status === 'APPROVED' && (
                      <label className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        Type
                        <select
                          value={m.merchantType}
                          disabled={acting === m.id}
                          onChange={e => { const t = e.target.value as 'RESTAURANT' | 'RETAIL_STORE' | 'CAR_RENTAL'; if (t !== m.merchantType) act(m.id, () => setMerchantType(m.id, t), `${m.businessName} is now a ${t === 'RETAIL_STORE' ? 'retail store' : t === 'CAR_RENTAL' ? 'car rental shop' : 'restaurant'}`); }}
                          className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold normal-case tracking-normal text-slate-700 hover:border-zana-primary disabled:opacity-50"
                        >
                          <option value="RESTAURANT">Restaurant</option>
                          <option value="RETAIL_STORE">Retail store</option>
                          <option value="CAR_RENTAL">Car rental shop</option>
                        </select>
                      </label>
                    )}
                    {m.status === 'APPROVED' && m.businessLat != null && m.locationStatus !== 'VERIFIED' && (
                      <button
                        onClick={() => act(m.id, () => verifyMerchantLocation(m.id), `${m.businessName} location verified`)}
                        disabled={acting === m.id}
                        className="rounded-xl bg-zana-primary px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                      >
                        Verify location
                      </button>
                    )}
                    {m.status === 'APPROVED' && m.locationStatus === 'VERIFIED' && (
                      <button
                        onClick={() => act(m.id, () => unverifyMerchantLocation(m.id), `${m.businessName} location un-verified`)}
                        disabled={acting === m.id}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-500 disabled:opacity-50"
                      >
                        ✓ Verified · undo
                      </button>
                    )}
                    {m.status === 'APPROVED' && (
                      <button
                        onClick={() => act(m.id, () => suspendMerchant(m.id), `${m.businessName} suspended`)}
                        disabled={acting === m.id}
                        className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white font-semibold text-xs px-4 py-2.5 rounded-xl disabled:opacity-50 transition-colors min-w-[90px] justify-center"
                      >
                        {acting === m.id ? (
                          <div className="w-3 h-3 border border-white/50 border-t-white rounded-full animate-spin" />
                        ) : (
                          <><Pause size={13} /> Suspend</>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
