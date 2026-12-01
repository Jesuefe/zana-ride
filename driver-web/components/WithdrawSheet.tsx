'use client';

import { useState } from 'react';
import { ArrowDownToLine, CheckCircle, Loader2, X } from 'lucide-react';
import { api } from '../lib/api/client';
import WithdrawPin, { pinMessage } from './WithdrawPin';

const CHIPS = [5000, 10000, 20000];

/** Bottom sheet: amount → number → PIN → clear fee summary. */
export default function WithdrawSheet({ balance, onClose, onDone }: { balance: number; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [fee, setFee] = useState(300);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState<number | null>(null);

  const amt = Number(amount) || 0;
  const maxAmt = Math.max(0, balance - fee);
  const phoneOk = phone.replace(/\D/g, '').length >= 9;
  const can = amt > 0 && amt <= maxAmt && phoneOk && pin.length === 6 && !busy;

  const submit = async () => {
    setBusy(true); setErr('');
    try {
      await api.post('/wallet/withdraw', { amount: amt, pin, phone: `+250${phone.replace(/\D/g, '')}` });
      setSent(amt); setPin(''); onDone();
    } catch (e: any) { setErr(pinMessage(e) ?? e?.message ?? 'Withdrawal failed. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={onClose}>
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-8" onClick={e => e.stopPropagation()}>
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-gray-200" />
        {sent !== null ? (
          <div className="flex flex-col items-center py-8 text-center">
            <CheckCircle size={44} className="mb-3 text-green-600" />
            <p className="text-lg font-black text-gray-900">{sent.toLocaleString()} RWF on its way</p>
            <p className="mt-1 text-sm text-gray-500">Check your phone. It usually arrives within a minute.</p>
            <button onClick={onClose} className="mt-6 w-full rounded-xl bg-zana-primary py-3 font-semibold text-white">Done</button>
          </div>
        ) : (
          <>
            <div className="mb-4 flex items-center justify-between">
              <p className="text-lg font-black text-gray-900">Withdraw to Mobile Money</p>
              <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-gray-400"><X size={18} /></button>
            </div>
            <p className="mb-4 rounded-xl bg-gray-50 px-3 py-2 text-xs text-gray-500">Available: <b className="text-gray-900">{balance.toLocaleString()} RWF</b> · You can withdraw up to <b className="text-gray-900">{maxAmt.toLocaleString()} RWF</b></p>

            <label className="mb-1 block text-xs font-medium text-gray-500">Amount (RWF)</label>
            <input value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="0"
              className="w-full rounded-xl border border-gray-200 px-4 py-3 text-2xl font-black focus:outline-none focus:ring-2 focus:ring-zana-primary/30" />
            <div className="mt-2 flex flex-wrap gap-2">
              {CHIPS.filter(c => c <= maxAmt).map(c => (
                <button key={c} onClick={() => setAmount(String(c))} className="rounded-full border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700">{c.toLocaleString()}</button>
              ))}
              {maxAmt > 0 && <button onClick={() => setAmount(String(maxAmt))} className="rounded-full bg-zana-primary/10 px-3 py-1.5 text-xs font-bold text-zana-primary">Max</button>}
            </div>

            <label className="mb-1 mt-4 block text-xs font-medium text-gray-500">MTN / Airtel number</label>
            <div className="flex gap-2">
              <div className="flex items-center rounded-xl border border-gray-200 px-3 text-sm text-gray-500">+250</div>
              <input value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 9))} inputMode="numeric" placeholder="788 123 456"
                className="flex-1 rounded-xl border border-gray-200 px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30" />
            </div>

            <div className="mt-4"><WithdrawPin pin={pin} setPin={setPin} onStatus={s => setFee(s.fee)} /></div>

            <div className="mt-4 space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">You receive</span><b>{amt.toLocaleString()} RWF</b></div>
              <div className="flex justify-between"><span className="text-gray-500">Withdrawal fee</span><span>{fee.toLocaleString()} RWF</span></div>
              <div className="flex justify-between border-t border-gray-200 pt-1.5"><span className="text-gray-500">Taken from wallet</span><b>{(amt + fee).toLocaleString()} RWF</b></div>
            </div>
            {amt > maxAmt && <p className="mt-2 text-xs text-red-600">That is more than your balance after the fee.</p>}
            {err && <p className="mt-2 text-xs text-red-600">{err}</p>}

            <button onClick={submit} disabled={!can} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-zana-primary py-3.5 font-semibold text-white disabled:opacity-40">
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ArrowDownToLine size={16} />}{busy ? 'Processing…' : 'Withdraw'}
            </button>
            <p className="mt-2 text-center text-[11px] text-gray-400">Market-run earnings go straight to your MoMo and never pay this fee.</p>
          </>
        )}
      </div>
    </div>
  );
}
