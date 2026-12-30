'use client';

import { rwf } from '../lib/api/rentals';

export type WalletQuote = { balance: number; charge: number; total: number; enough: boolean };

/** Two big choices: pay from the Zana wallet, or with mobile money. */
export function PayMethodTabs({ method, onChange, wallet, momoUnavailable }: { method: 'wallet' | 'momo'; onChange: (m: 'wallet' | 'momo') => void; wallet: WalletQuote | null; momoUnavailable?: boolean }) {
  const opt = (m: 'wallet' | 'momo', title: string, sub: string) => (
    <button type="button" onClick={() => onChange(m)} aria-pressed={method === m} disabled={m === 'momo' && momoUnavailable}
      className={'flex-1 rounded-2xl border p-3 text-left ' + (method === m ? 'border-2 border-[#00A082] bg-[#e4f2ec]' : 'border-[#e3e8e2] bg-white') + (m === 'momo' && momoUnavailable ? ' opacity-50' : '')}>
      <span className="block text-sm font-extrabold text-[#17342b]">{title}</span>
      <span className="block text-[11px] text-gray-500">{sub}</span>
    </button>
  );
  return (
    <div className="flex gap-2">
      {opt('wallet', 'Zana wallet', wallet ? `Balance ${rwf(wallet.balance)}` : 'Instant')}
      {opt('momo', 'Mobile money', momoUnavailable ? 'Not available right now' : 'MTN or Airtel')}
    </div>
  );
}

export function WalletPayCard({ wallet, price, busy, onPay }: { wallet: WalletQuote | null; price: number; busy: boolean; onPay: () => void }) {
  if (!wallet) return <p className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5 text-xs text-gray-500">Checking your wallet…</p>;
  return (
    <div className="rounded-2xl border border-[#e3e8e2] bg-white p-3.5">
      <div className="flex items-center justify-between text-sm"><span className="text-gray-500">Wallet balance</span><b className="text-[#17342b]">{rwf(wallet.balance)}</b></div>
      {wallet.charge > 0 && <div className="mt-1 flex items-center justify-between text-xs text-gray-500"><span>Processing fee</span><span>{rwf(wallet.charge)}</span></div>}
      {wallet.enough
        ? <p className="mt-2 text-[11px] leading-4 text-gray-500">Taken from your wallet right now. If this ride or rental is cancelled, the refund goes back to your wallet.</p>
        : <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">Your wallet is {rwf(wallet.total - wallet.balance)} short. Top up your wallet, or pay with mobile money.</p>}
      <button onClick={onPay} disabled={busy || !wallet.enough} className="mt-3 w-full rounded-full bg-[#00A082] py-3.5 text-sm font-extrabold text-white disabled:opacity-40">{busy ? 'Please wait…' : `Pay ${rwf(wallet.total)} from wallet`}</button>
    </div>
  );
}
