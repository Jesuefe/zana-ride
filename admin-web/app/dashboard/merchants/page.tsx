'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pause, RefreshCw, Download } from 'lucide-react';
import AdminShell from '../../../components/AdminShell';
import LocationReview from '../../../components/LocationReview';
import { getMerchants, approveMerchant, suspendMerchant, setMerchantFeatured, unverifyMerchantLocation, setMerchantType } from '../../../lib/api/admin';

export default function MerchantsPage() {
  const router = useRouter();
  const [merchants, setMerchants] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [reviewing, setReviewing] = useState<any>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await getMerchants(filter || undefined);
      setMerchants(data);
    } catch (e: any) {
      // The file already has a toast mechanism for action failures below —
      // this load failure was the one path that never used it, so a broken
      // fetch looked identical to "no merchants match this filter".
      setToast(e?.message ?? 'Could not load merchants. Pull to refresh.');
      setTimeout(() => setToast(''), 3000);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [filter]);

  const act = async (id: string, fn: () => Promise<any>, msg: string) => {
    setActing(id);
    try {
      await fn();
      setToast(msg);
      setTimeout(() => setToast(''), 3000);
      // Reload all merchants so status change is visible
      const data = await getMerchants(filter || undefined);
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

  return (
    <AdminShell>
      <div className="relative">
        {reviewing && (
          <LocationReview shop={reviewing} onClose={() => { setReviewing(null); void load(); }}
            onDone={message => { setReviewing(null); setToast(message); setTimeout(() => setToast(''), 5000); void load(); }} />
        )}
        {/* Toast */}
        {toast && (
          <div className="fixed top-4 right-4 z-50 bg-gray-900 text-white text-sm font-semibold px-4 py-3 rounded-xl shadow-lg">
            {toast}
          </div>
        )}

        <div className="mb-5 bg-white rounded-2xl shadow-sm p-5 flex items-center justify-between gap-4">
          <div>
            <p className="font-bold text-gray-900">Zana Merchant Android App</p>
            <p className="text-xs text-gray-500 mt-1">Install the latest merchant APK on Android devices.</p>
          </div>
          <a
            href="https://zana.ajumalink.com/api/v1/downloads/merchant.apk"
            className="shrink-0 inline-flex items-center gap-2 bg-zana-primary hover:bg-zana-primary-dark text-white font-semibold text-xs px-4 py-2.5 rounded-xl"
          >
            <Download size={14} /> Download APK
          </a>
        </div>

        <div className="flex items-center justify-between mb-5">
          <h1 className="text-2xl font-bold text-gray-900">Merchants</h1>
          <button onClick={load} className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-800">
            <RefreshCw size={13} /> Refresh
          </button>
        </div>

        {/* Filter tabs with counts */}
        <div className="flex gap-2 mb-5 flex-wrap">
          {[
            { val: '', label: `All (${counts.all})` },
            { val: 'PENDING', label: `Pending (${counts.PENDING})` },
            { val: 'APPROVED', label: `Approved (${counts.APPROVED})` },
            { val: 'SUSPENDED', label: `Suspended (${counts.SUSPENDED})` },
            { val: 'REJECTED', label: `Rejected (${counts.REJECTED})` },
          ].map(({ val, label }) => (
            <button key={val} onClick={() => setFilter(val)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                filter === val
                  ? 'bg-zana-primary text-white border-zana-primary'
                  : 'bg-white text-gray-600 border-gray-200 hover:border-zana-primary'
              }`}>
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-6 h-6 border-2 border-zana-primary border-t-transparent rounded-full animate-spin" />
          </div>
        ) : merchants.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center shadow-sm">
            <p className="text-gray-400">No merchants found</p>
          </div>
        ) : (
          <div className="space-y-3">
            {merchants.map(m => (
              <div key={m.id} className="bg-white rounded-2xl shadow-sm p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <p className="font-bold text-gray-900">{m.businessName}</p>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        m.status === 'APPROVED' ? 'bg-green-100 text-green-700' :
                        m.status === 'PENDING' ? 'bg-amber-100 text-amber-700' :
                        'bg-gray-100 text-gray-600'
                      }`}>{m.status}</span>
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
                      {m.businessLat != null ? `📍 ${Number(m.businessLat).toFixed(5)}, ${Number(m.businessLng).toFixed(5)}` : '📍 No location set'} · {m.locationStatus === 'VERIFIED' ? 'verified' : m.locationStatus === 'PENDING_VERIFICATION' ? 'waiting for verification' : m.locationStatus === 'REJECTED' ? `rejected: ${m.locationRejectionReason ?? ''}` : 'not set'}
                    </p>
                  </div>

                  {/* Application review and account actions */}
                  <div className="flex flex-col gap-2 shrink-0">
                    <button onClick={() => router.push('/dashboard/merchant-review?id=' + encodeURIComponent(m.id))} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-zana-primary">Review application</button>
                    {m.status === 'APPROVED' && (
                      <button
                        onClick={() => act(m.id, () => setMerchantFeatured(m.id, !m.featured, m.featured ? null : 1), m.featured ? `${m.businessName} removed from featured` : `${m.businessName} is now featured`)}
                        disabled={acting === m.id}
                        className={`rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50 ${m.featured ? 'bg-amber-100 text-amber-800' : 'border border-slate-200 bg-white text-slate-700 hover:border-zana-primary'}`}
                      >
                        {m.featured ? '★ Featured' : '☆ Feature'}
                      </button>
                    )}
                    {m.status === 'APPROVED' && (
                      <button
                        onClick={() => act(m.id, () => setMerchantType(m.id, m.merchantType === 'RETAIL_STORE' ? 'RESTAURANT' : 'RETAIL_STORE'), `${m.businessName} is now a ${m.merchantType === 'RETAIL_STORE' ? 'restaurant' : 'retail store'}`)}
                        disabled={acting === m.id}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:border-zana-primary disabled:opacity-50"
                      >
                        {m.merchantType === 'RETAIL_STORE' ? 'Retail store · switch' : 'Restaurant · switch'}
                      </button>
                    )}
                    {m.status === 'APPROVED' && m.businessLat != null && m.locationStatus !== 'VERIFIED' && (
                      <button
                        onClick={() => setReviewing(m)}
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
    </AdminShell>
  );
}
