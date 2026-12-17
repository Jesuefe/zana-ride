'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Check, MapPin, X } from 'lucide-react';
import { api, fetchBlobUrl } from '../../../lib/api/client';

const BADGE: Record<string, string> = { UNVERIFIED: 'bg-slate-100 text-slate-600', PENDING: 'bg-amber-100 text-amber-700', VERIFIED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-red-100 text-red-700', DRAFT: 'bg-slate-100 text-slate-600', SUBMITTED: 'bg-amber-100 text-amber-700' };
const TRACKS = [['location', 'Pin'], ['entrance', 'Entrances'], ['access', 'Directions'], ['evidence', 'Photos']] as const;

function Photo({ src, big }: { src?: string | null; big?: boolean }) {
  const [url, setUrl] = useState<string | null>(src && src.startsWith('http') ? src : null);
  useEffect(() => {
    if (!src || src.startsWith('http')) { setUrl(src || null); return; }
    let o: string | null = null; let off = false;
    fetchBlobUrl(src).then((u) => { o = u; if (!off) setUrl(u); }).catch(() => undefined);
    return () => { off = true; if (o) URL.revokeObjectURL(o); };
  }, [src]);
  if (!url) return <div className="flex h-28 items-center justify-center rounded-xl bg-slate-100 text-[10px] text-slate-400">…</div>;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="" className={'w-full rounded-xl object-cover ' + (big ? 'h-48' : 'h-28')} /></a>;
}

function List() {
  const router = useRouter();
  const [status, setStatus] = useState('SUBMITTED');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { setRows(null); api.get<any[]>(`/admin/merchant-places?status=${status}`).then(setRows).catch(() => setRows([])); }, [status]);
  return (
    <div className="mx-auto max-w-3xl p-4">
      <h1 className="text-xl font-bold text-slate-900">Merchant places</h1>
      <p className="text-sm text-slate-500">Review the pin, entrances, directions and photos merchants submit.</p>
      <div className="mt-3 flex gap-2 overflow-x-auto">
        {['SUBMITTED', 'VERIFIED', 'REJECTED', 'DRAFT'].map((s) => <button key={s} onClick={() => setStatus(s)} className={'rounded-full px-3 py-1.5 text-xs font-bold ' + (status === s ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>{s}</button>)}
      </div>
      <div className="mt-4 space-y-2">
        {rows === null && <p className="text-sm text-slate-400">Loading…</p>}
        {rows?.length === 0 && <p className="text-sm text-slate-400">Nothing here.</p>}
        {rows?.map((r) => (
          <button key={r.id} onClick={() => router.push(`/dashboard/places?id=${r.id}`)} className="flex w-full items-center justify-between rounded-2xl border border-slate-100 bg-white p-4 text-left shadow-sm">
            <div><p className="font-bold text-slate-900">{r.businessName || r.merchantId}</p><p className="text-xs text-slate-500">v{r.version} · {r.photos} photos · {r.entrances} entrances{r.submittedAt ? ' · ' + new Date(r.submittedAt).toLocaleDateString() : ''}</p></div>
            <span className={'rounded-full px-2.5 py-1 text-[11px] font-bold ' + BADGE[r.status]}>{r.status}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Detail({ id }: { id: string }) {
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get<any>(`/admin/merchant-places/${id}`).then(setD).catch((e) => setErr(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  if (err) return <p className="p-4 text-sm text-red-600">{err}</p>;
  if (!d) return <p className="p-4 text-sm text-slate-400">Loading…</p>;
  const p = d.place; const m = d.merchant;
  const review = async (body: any) => { setBusy(true); setErr(''); try { setD(await api.post<any>(`/admin/merchant-places/${id}/review`, body)); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const canReview = p.status === 'SUBMITTED';
  const states: Record<string, string> = { location: p.locationState, entrance: p.entranceState, access: p.accessState, evidence: p.evidenceState };
  const far = m?.businessLat != null ? Math.round(Math.hypot((p.lat - m.businessLat) * 111320, (p.lng - m.businessLng) * 111320 * Math.cos((p.lat * Math.PI) / 180))) : null;
  return (
    <div className="mx-auto max-w-3xl p-4 pb-24">
      <button onClick={() => router.push('/dashboard/places')} className="mb-3 flex items-center gap-1 text-sm font-bold text-slate-500"><ArrowLeft size={16} /> All places</button>
      <h1 className="text-xl font-bold text-slate-900">{m?.businessName}</h1>
      <p className="text-xs text-slate-500">Version {p.version} · <span className={'rounded-full px-2 py-0.5 font-bold ' + BADGE[p.status]}>{p.status}</span></p>
      {err && <p className="mt-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}

      <section className="mt-4 rounded-2xl border border-slate-100 bg-white p-4">
        <h2 className="flex items-center gap-2 text-sm font-bold"><MapPin size={15} /> Pin</h2>
        <p className="mt-1 text-sm text-slate-700">{p.lat.toFixed(6)}, {p.lng.toFixed(6)}{p.accuracyM != null ? ` · GPS ±${Math.round(p.accuracyM)} m` : ''}</p>
        {far != null && <p className="text-xs text-slate-500">{far} m from the coordinates currently used for discovery</p>}
        <p className="mt-1 text-xs text-slate-500">{[p.addressText, p.buildingName, p.floor, p.landmarks].filter(Boolean).join(' · ') || 'No address details'}</p>
        <a className="mt-2 inline-block text-xs font-bold text-blue-600 underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${p.lat},${p.lng}&z=19&t=k`}>Open satellite view</a>
      </section>
      <section className="mt-3 rounded-2xl border border-slate-100 bg-white p-4"><h2 className="text-sm font-bold">Entrances</h2>
        {p.entrances.length === 0 && <p className="text-xs text-slate-400">None</p>}
        {p.entrances.map((e: any) => <p key={e.id} className="mt-1 text-sm text-slate-700"><b>{e.kind}</b> · {e.lat.toFixed(5)}, {e.lng.toFixed(5)} · {e.description || 'no note'}</p>)}</section>
      <section className="mt-3 rounded-2xl border border-slate-100 bg-white p-4"><h2 className="text-sm font-bold">Directions</h2>
        {p.accessRoutes.length === 0 && <p className="text-xs text-slate-400">None</p>}
        {p.accessRoutes.map((r: any) => <p key={r.id} className="mt-1 text-sm text-slate-700">{r.description}</p>)}</section>
      <section className="mt-3 rounded-2xl border border-slate-100 bg-white p-4"><h2 className="text-sm font-bold">Photos</h2>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{p.evidence.map((e: any) => <div key={e.id}><Photo src={e.imageUrl || e.thumbUrl} /><p className="mt-0.5 text-[10px] font-bold text-slate-500">{e.kind}{e.state !== 'READY' ? ' · ' + e.state : ''}</p></div>)}</div></section>

      <section className="mt-3 rounded-2xl border border-slate-100 bg-white p-4">
        <h2 className="text-sm font-bold">Verification</h2>
        <div className="mt-2 space-y-2">
          {TRACKS.map(([k, label]) => (
            <div key={k} className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2">
              <div className="flex items-center gap-2 text-sm"><span>{label}</span><span className={'rounded-full px-2 py-0.5 text-[10px] font-bold ' + BADGE[states[k]]}>{states[k]}</span></div>
              {canReview && <div className="flex gap-1"><button disabled={busy} onClick={() => review({ [k]: 'VERIFIED' })} className="rounded-lg bg-emerald-600 p-1.5 text-white" aria-label={`Approve ${label}`}><Check size={14} /></button><button disabled={busy || !reason.trim()} onClick={() => review({ [k]: 'REJECTED', reason })} className="rounded-lg bg-red-600 p-1.5 text-white disabled:opacity-40" aria-label={`Reject ${label}`}><X size={14} /></button></div>}
            </div>
          ))}
        </div>
        {canReview && <>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Reason for the merchant (required to reject)" className="mt-3 w-full rounded-xl border border-slate-200 p-2.5 text-sm" />
          <button disabled={busy} onClick={() => review({ location: 'VERIFIED', entrance: 'VERIFIED', access: 'VERIFIED', evidence: 'VERIFIED' })} className="mt-2 w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white">Approve everything</button>
        </>}
        {p.rejectionReason && <p className="mt-2 text-xs text-red-600">Rejected: {p.rejectionReason}</p>}
        <p className="mt-2 text-[11px] text-slate-400">When all four are approved, the merchant becomes verified and discovery uses this pin.</p>
      </section>
    </div>
  );
}

function Content() {
  const id = useSearchParams().get('id');
  return id ? <Detail id={id} /> : <List />;
}
export default function PlacesPage() { return <Suspense fallback={null}><Content /></Suspense>; }
