'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Loader2, CheckCircle2, Clock, Info } from 'lucide-react';
import { api } from '../../../lib/api/client';

type Item = { walletTxId: string; amount: number; fee: number; payoutAmount: number; at: string; canRefund: boolean; blockedBecause: string | null; refundStatus: string | null };
type Eligible = { fee: number; feePercent: number; windowDays: number; balance: number; items: Item[] };
const rwf = (n: number) => `${Math.round(n).toLocaleString('en-US')} RWF`;
const WHY: Record<string, string> = { SPENT: 'Already used', TOO_SMALL: 'Too small to refund', ALREADY_REQUESTED: 'Requested' };
const ERR: Record<string, string> = { TOPUP_ALREADY_SPENT: 'That money has already been used.', REFUND_WINDOW_PASSED: 'This top-up is too old to refund.', TOPUP_TOO_SMALL_TO_REFUND: 'This top-up is too small to refund.', REFUND_ALREADY_REQUESTED: 'You already asked for this one.' };
const STATUS: Record<string, string> = { REQUESTED: 'Under review', PAYING: 'Sending', SENT: 'Sent, arriving soon', PAID: 'Paid', REJECTED: 'Declined', FAILED: 'Not sent, money back in wallet' };

export default function RefundsPage() {
  const router = useRouter();
  const [el, setEl] = useState<Eligible | null>(null); const [mine, setMine] = useState<any[]>([]);
  const [pick, setPick] = useState<Item | null>(null); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const load = () => Promise.all([api.get<Eligible>('/wallet/refunds/eligible'), api.get<any[]>('/wallet/refunds')]).then(([a, b]) => { setEl(a); setMine(b); }).catch(() => {});
  useEffect(() => { load(); }, []);
  const submit = async () => {
    if (!pick) return; setBusy(true); setErr('');
    try { await api.post('/wallet/refunds', { walletTxId: pick.walletTxId, reason: reason.trim() || undefined }); setDone(true); setPick(null); setReason(''); await load(); }
    catch (e: any) { const m = String(e?.message ?? ''); setErr(Object.entries(ERR).find(([k]) => m.includes(k))?.[1] ?? 'Could not send your request. Try again.'); }
    finally { setBusy(false); }
  };
  const items = (el?.items ?? []).filter(i => i.canRefund);

  return <div className="min-h-screen bg-gray-50 pb-10">
    <div className="bg-zana-primary-dark px-4 pt-12 pb-6"><button onClick={() => router.back()} className="mb-3 flex items-center gap-1 text-sm text-white/70"><ArrowLeft size={16} /> Back</button>
      <h1 className="text-xl font-bold text-white">Refund a top-up</h1><p className="mt-1 text-xs text-white/60">Get unspent top-ups back to your mobile money.</p></div>
    <div className="space-y-4 p-4">
      <div className="flex gap-2 rounded-xl bg-blue-50 p-3 text-xs text-blue-800"><Info size={16} className="mt-0.5 shrink-0" /><p>You can refund top-ups from the last {el?.windowDays ?? 30} days that you have not used. A refund fee of <b>{rwf(el?.fee ?? 300)} + {el?.feePercent ?? 3.5}%</b> of the top-up applies. The money goes back to the number you topped up with. We hold it from your wallet while we review.</p></div>
      {done && <div className="flex items-center gap-2 rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-700"><CheckCircle2 size={18} /> Request sent. We will email you.</div>}
      <div className="rounded-xl bg-white p-4 shadow-sm"><p className="mb-3 font-semibold text-gray-900">Top-ups you can refund</p>
        {!el ? <Loader2 className="animate-spin text-gray-400" /> : items.length === 0 ? <p className="text-sm text-gray-500">No top-ups can be refunded right now. Money you already used cannot be refunded.</p> :
          <div className="space-y-2">{items.map(i => <button key={i.walletTxId} onClick={() => { setPick(i); setErr(''); setDone(false); }} className="flex w-full items-center justify-between rounded-xl border border-gray-200 p-3 text-left">
            <div><p className="font-semibold text-gray-900">{rwf(i.amount)}</p><p className="text-xs text-gray-500">{new Date(i.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p></div>
            <span className="text-xs font-semibold text-zana-primary">Refund</span></button>)}</div>}
      </div>
      {mine.length > 0 && <div className="rounded-xl bg-white p-4 shadow-sm"><p className="mb-3 font-semibold text-gray-900">Your requests</p><div className="space-y-3">{mine.map(r => <div key={r.id} className="flex items-start justify-between gap-3">
        <div><p className="text-sm font-semibold text-gray-900">{rwf(r.payoutAmount)} <span className="text-xs font-normal text-gray-400">of {rwf(r.amount)}</span></p><p className="text-xs text-gray-500">{new Date(r.createdAt).toLocaleDateString()} · to {r.phone}</p>{r.reviewNote && <p className="text-xs text-gray-500">{r.reviewNote}</p>}</div>
        <span className="flex items-center gap-1 text-xs font-semibold text-gray-600"><Clock size={12} />{STATUS[r.status] ?? r.status}</span></div>)}</div></div>}
    </div>
    {pick && <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={() => setPick(null)}><div className="w-full rounded-t-3xl bg-white p-5 pb-8" onClick={e => e.stopPropagation()}>
      <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-gray-200" /><p className="text-lg font-black text-gray-900">Refund {rwf(pick.amount)}</p>
      <div className="mt-3 space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm"><div className="flex justify-between"><span className="text-gray-500">Top-up</span><span>{rwf(pick.amount)}</span></div><div className="flex justify-between"><span className="text-gray-500">Refund fee</span><span>− {rwf(pick.fee)}</span></div><div className="flex justify-between border-t pt-1.5 font-bold"><span>You receive</span><span>{rwf(pick.payoutAmount)}</span></div></div>
      <input value={reason} onChange={e => setReason(e.target.value)} maxLength={300} placeholder="Reason (optional)" className="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm" />
      {err && <p className="mt-2 text-xs text-red-600">{err}</p>}
      <button onClick={submit} disabled={busy} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-zana-primary py-3 font-semibold text-white disabled:opacity-40">{busy && <Loader2 size={16} className="animate-spin" />} Request refund</button>
    </div></div>}
  </div>;
}
