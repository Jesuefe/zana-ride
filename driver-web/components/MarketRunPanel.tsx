'use client';

import { useEffect, useState } from 'react';
import { ShoppingBasket, Check } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';

type RunItem = { id: string; name: string; quantity: number; status: string; zanaPrice: number; purchaseCost: number; actualPurchasePrice: number | null };
type Run = {
  deliveryId: string; status: string;
  market: { name: string; address: string } | null;
  items: RunItem[]; shoppingMoney: number;
  fund: { status: string; authorizedAmount: number; withdrawnAmount: number; actualSpend: number | null; remainingAmount: number | null } | null;
  distanceToMarketM: number | null; geofenceM: number; atMarket: boolean;
};

const ERRORS: Record<string, string> = {
  CUSTOMER_ITEM_DECISION_REQUIRED: 'Waiting for the customer to decide about an unavailable item.',
  PAYOUT_FAILED_TRY_AGAIN: 'Could not send the money right now. Try again in a minute.',
  PAYOUT_IN_PROGRESS: 'Sending in progress…',
  PURCHASE_SPEND_EXCEEDS_WITHDRAWN_FUNDS: 'You cannot spend more than the shopping money you received.',
};

export default function MarketRunPanel({ deliveryId }: { deliveryId: string }) {
  const { dt } = useLang();
  const [run, setRun] = useState<Run | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [spend, setSpend] = useState('');

  const load = () => api.get<Run>(`/driver-market/runs/${deliveryId}`).then(setRun).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [deliveryId]);

  const act = async (fn: () => Promise<any>) => {
    setBusy(true); setErr('');
    try { setRun(await fn()); }
    catch (e: any) {
      const m = String(e?.message ?? '');
      const key = Object.keys(ERRORS).find(k => m.includes(k));
      setErr(key ? ERRORS[key] : m.includes('NOT_AT_MARKET') ? 'You must be at the market to get the shopping money.' : 'Something went wrong. Try again.');
    } finally { setBusy(false); }
  };

  if (!run) return null;
  const money = (n: number) => `${n.toLocaleString()} RWF`;
  const fund = run.fund;
  const received = fund && ['WITHDRAWN', 'RECONCILED'].includes(fund.status);
  const done = fund?.status === 'RECONCILED';

  return (
    <div className="bg-white border border-gray-100 rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ShoppingBasket size={18} className="text-zana-primary" />
        <p className="font-black text-gray-900">{dt('Market run')}{run.market ? ` — ${run.market.name}` : ''}</p>
      </div>

      <div className="space-y-1.5">
        {run.items.map(i => (
          <div key={i.id} className="flex items-start justify-between gap-2 text-sm">
            <div className="min-w-0">
              <p className={`font-semibold ${['REFUNDED', 'REMOVED'].includes(i.status) ? 'line-through text-gray-400' : 'text-gray-900'}`}>{i.name} ×{i.quantity}</p>
              <p className="text-xs text-gray-500">{dt('Zana price')}: {money(i.zanaPrice * i.quantity)}</p>
              {i.status === 'UNAVAILABLE_PENDING' && <p className="text-xs text-amber-600">{dt('Customer is choosing what to do')}</p>}
            </div>
            {!received && run.status === 'COURIER_ASSIGNED' && i.status === 'AVAILABLE' && (
              <button disabled={busy} onClick={() => act(() => api.post<Run>(`/driver-market/runs/${deliveryId}/items/${i.id}/unavailable`))}
                className="text-xs font-bold text-red-600 border border-red-200 rounded-lg px-2 py-1 shrink-0">{dt('Not available')}</button>
            )}
          </div>
        ))}
      </div>

      {!received && (
        <>
          <div className="bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 text-xs text-amber-800">
            {dt('Shopping money')}: <b>{money(run.shoppingMoney)}</b> — {dt('sent to your MoMo once you are at the market. Never use your own money.')}
            {run.distanceToMarketM != null && !run.atMarket && <div className="mt-1">{run.distanceToMarketM} m {dt('from the market (need within')} {run.geofenceM} m)</div>}
          </div>
          <button disabled={busy || !run.atMarket || run.shoppingMoney <= 0}
            onClick={() => act(() => api.post<Run>(`/driver-market/runs/${deliveryId}/float/withdraw`))}
            className="w-full bg-zana-primary text-white font-black py-3 rounded-xl disabled:opacity-50">
            {dt('Send shopping money to my MoMo')}
          </button>
        </>
      )}

      {received && !done && (
        <div className="space-y-2">
          <p className="text-xs text-gray-600">{dt('Received')}: <b>{money(fund!.withdrawnAmount)}</b>. {dt('After shopping, enter what you actually spent. Any unused money goes back to the customer.')}</p>
          <input inputMode="numeric" value={spend} onChange={e => setSpend(e.target.value.replace(/\D/g, ''))}
            placeholder={dt('Total spent (RWF)')} className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-base" />
          <button disabled={busy || spend === ''}
            onClick={() => act(() => api.post<Run>(`/driver-market/runs/${deliveryId}/float/reconcile`, { actualSpend: Number(spend) }))}
            className="w-full bg-zana-primary text-white font-black py-3 rounded-xl disabled:opacity-50">
            {dt('I finished shopping')}
          </button>
        </div>
      )}

      {done && (
        <div className="flex items-center gap-2 text-sm text-green-700 bg-green-50 rounded-xl px-3 py-2">
          <Check size={16} /> {dt('Shopping done')}: {money(fund!.actualSpend ?? 0)}{(fund!.remainingAmount ?? 0) > 0 ? ` · ${money(fund!.remainingAmount!)} ${dt('returned to the customer')}` : ''}
        </div>
      )}

      {err && <p className="text-xs text-red-600">{dt(err)}</p>}
    </div>
  );
}
