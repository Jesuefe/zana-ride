'use client';
import { useEffect, useMemo, useState } from 'react';
import { Check, X, Trash2, RefreshCw, ImageOff } from 'lucide-react';
import { getProducts, reviewProduct, deleteProduct } from '../../../lib/api/admin';
import { PageHeader, StatusTabs, StatusBadge, SearchBox, EmptyState } from '../../../components/ui';

export default function ProductsPage() {
  const [products, setProducts] = useState<any[]>([]);
  const [tab, setTab] = useState('PENDING');
  const [q, setQ] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  const load = () => getProducts().then(p => setProducts(p || [])).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { load(); }, []);

  const count = (s: string) => products.filter(p => p.status === s).length;
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products.filter(p => tab === 'ALL' || p.status === tab)
      .filter(p => !term || [p.name, p.merchant?.businessName, p.category].some((v: any) => String(v || '').toLowerCase().includes(term)));
  }, [products, tab, q]);

  const act = async (id: string, status: 'APPROVED' | 'REJECTED') => {
    setBusy(id);
    try { await reviewProduct(id, status, notes[id] || undefined); setNotes(n => ({ ...n, [id]: '' })); await load(); } finally { setBusy(''); }
  };

  return (
    <>
      <PageHeader eyebrow="Commerce" title="Products" desc="Review the dishes and items merchants add before customers can see them."
        actions={<><SearchBox value={q} onChange={setQ} placeholder="Product or merchant" /><button onClick={() => { setLoading(true); load(); }} aria-label="Refresh" className="rounded-xl border border-slate-200 bg-white p-2.5 text-slate-600 hover:bg-slate-50"><RefreshCw size={16} /></button></>} />
      <StatusTabs value={tab} onChange={setTab} tabs={[
        { key: 'PENDING', label: 'Needs review', count: count('PENDING'), tone: 'amber' },
        { key: 'APPROVED', label: 'Approved', count: count('APPROVED'), tone: 'green' },
        { key: 'REJECTED', label: 'Rejected', count: count('REJECTED'), tone: 'red' },
        { key: 'ALL', label: 'All', count: products.length },
      ]} />
      {loading ? <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">Loading products…</div>
        : shown.length === 0 ? <EmptyState title={tab === 'PENDING' ? 'No products waiting for review' : 'No products here'} />
        : <div className="grid gap-3 lg:grid-cols-2">
          {shown.map(p => (
            <div key={p.id} className="flex gap-4 rounded-2xl border border-slate-200 bg-white p-4">
              {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-24 w-24 shrink-0 rounded-xl object-cover" /> : <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-300"><ImageOff size={22} /></div>}
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="truncate font-extrabold text-slate-900">{p.name}</p><p className="truncate text-xs font-semibold text-slate-500">{p.merchant?.businessName}</p></div>
                  <StatusBadge status={p.status} />
                </div>
                <p className="mt-1.5 text-sm font-bold text-slate-800">{p.price?.toLocaleString()} RWF <span className="font-medium text-slate-500">· {p.category} · stock {p.stock}</span></p>
                {p.description && <p className="mt-1 line-clamp-2 text-xs text-slate-500">{p.description}</p>}
                {p.adminNote && <p className="mt-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">Note: {p.adminNote}</p>}
                {p.status === 'PENDING' && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input value={notes[p.id] || ''} onChange={e => setNotes(n => ({ ...n, [p.id]: e.target.value }))} placeholder="Reason if rejecting (optional)" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs" />
                    <button disabled={busy === p.id} onClick={() => act(p.id, 'APPROVED')} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"><Check size={13} /> Approve</button>
                    <button disabled={busy === p.id} onClick={() => act(p.id, 'REJECTED')} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50"><X size={13} /> Reject</button>
                  </div>
                )}
                <button onClick={async () => { if (confirm('Delete this product?')) { await deleteProduct(p.id); load(); } }} className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-rose-600"><Trash2 size={11} /> Delete</button>
              </div>
            </div>
          ))}
        </div>}
    </>
  );
}
