'use client';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { fetchMyOrders, updateOrderStatus, declineOrder, fetchMerchantEarnings, MerchantEarnings } from '../../lib/api/merchant';
import { Package, ChevronRight, Truck } from 'lucide-react';
import { useLang } from '../../lib/LangContext';

// Merchant only handles: PENDING → CONFIRMED → PREPARING → READY_FOR_PICKUP
// After READY_FOR_PICKUP, Zana dispatches a driver automatically
const MERCHANT_NEXT: Record<string, { label: string; next: string }> = {
  PENDING:     { label: 'Confirm order', next: 'CONFIRMED' },
  CONFIRMED:   { label: 'Start preparing', next: 'PREPARING' },
  PREPARING:   { label: 'Ready for pickup', next: 'READY_FOR_PICKUP' },
};

const STATUS_STYLE: Record<string, string> = {
  PENDING:          'bg-amber-100 text-amber-700',
  CONFIRMED:        'bg-blue-100 text-blue-700',
  PREPARING:        'bg-indigo-100 text-indigo-700',
  READY_FOR_PICKUP: 'bg-purple-100 text-purple-700',
  OUT_FOR_DELIVERY: 'bg-cyan-100 text-cyan-700',
  DELIVERED:        'bg-green-100 text-green-700',
  CANCELLED:        'bg-gray-100 text-gray-600',
};

const STATUS_LABEL: Record<string, string> = {
  PENDING:          'New order',
  CONFIRMED:        'Confirmed',
  PREPARING:        'Preparing',
  READY_FOR_PICKUP: 'Ready for pickup',
  OUT_FOR_DELIVERY: 'Driver delivering',
  DELIVERED:        'Delivered',
  CANCELLED:        'Cancelled',
};

export default function OrdersPage() { const {t}=useLang();
  const searchParams = useSearchParams();
  const highlightedOrderId = searchParams.get('orderId');
  const [orders, setOrders] = useState<any[]>([]);
  const [advancing, setAdvancing] = useState<string | null>(null);
  const [filter, setFilter] = useState('active');
  const [earnings, setEarnings] = useState<MerchantEarnings | null>(null);
  const [error, setError] = useState('');
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState('');
  const [declineBusy, setDeclineBusy] = useState(false);

  const confirmDecline = async () => {
    if (!declining || !declineReason.trim()) return;
    setDeclineBusy(true); setError('');
    try { await declineOrder(declining, declineReason.trim()); setDeclining(null); setDeclineReason(''); await load(); }
    catch (e: any) { setError(e?.message ?? 'Could not decline the order.'); }
    finally { setDeclineBusy(false); }
  };

  const load = () => {
    fetchMyOrders().then(setOrders).catch(() => {});
    fetchMerchantEarnings().then(setEarnings).catch(() => {});
  };

  useEffect(() => {
    load();
    const i = setInterval(load, 6000);
    return () => clearInterval(i);
  }, []);

  const advance = async (id: string, next: string) => {
    setAdvancing(id); setError('');
    try { await updateOrderStatus(id, next); await load(); }
    catch (e: any) { setError(e?.message ?? 'Could not update the order.'); }
    finally { setAdvancing(null); }
  };

  const filtered = orders.filter(o => {
    if (highlightedOrderId) return o.id === highlightedOrderId;
    if (filter === 'active') return !['DELIVERED','CANCELLED'].includes(o.status);
    if (filter === 'done') return ['DELIVERED','CANCELLED'].includes(o.status);
    return true;
  });

  return (
    <div className="max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-5">
        <h1 className="text-xl font-bold text-gray-900">{t('Orders')}</h1>
        <div className="flex flex-wrap justify-end gap-2">
          {[['active','Active'],['done','Done'],['all','All']].map(([val,label]) => (
            <button key={val} onClick={() => setFilter(val)}
              className={`text-xs px-3 py-1.5 rounded-lg font-semibold border transition-colors ${
                filter === val ? 'bg-zana-primary text-white border-zana-primary' : 'bg-white text-gray-600 border-gray-200'
              }`}>{t(label)}</button>
          ))}
        </div>
      </div>

      {error && <div className="mb-3 rounded-xl bg-red-50 border border-red-100 px-3 py-2 text-xs text-red-700">{error}</div>}

      <div className="flex items-center justify-between mb-3">
        {highlightedOrderId ? <button onClick={() => window.history.back()} className="text-xs font-bold text-zana-primary">← All orders</button> : <span />}
      </div>

      <div className="space-y-3">
        {highlightedOrderId && filtered.length === 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 text-sm text-amber-800">This order is no longer available in your merchant account.</div>
        )}

        {!highlightedOrderId && filtered.length === 0 && (
          <div className="bg-white rounded-2xl p-10 text-center shadow-sm">
            <Package size={32} className="text-gray-200 mx-auto mb-2" />
            <p className="text-sm text-gray-400">{t('No orders here')}</p>
          </div>
        )}

        {filtered.map(o => {
          const action = MERCHANT_NEXT[o.status];
          const isDriverHandling = ['READY_FOR_PICKUP','OUT_FOR_DELIVERY'].includes(o.status);
          const isDone = ['DELIVERED','CANCELLED'].includes(o.status);

          return (
            <div key={o.id} className={`bg-white rounded-2xl shadow-sm overflow-hidden border-l-4 ${
              o.status === 'PENDING' ? 'border-amber-400' :
              isDone ? 'border-gray-200' :
              isDriverHandling ? 'border-cyan-400' :
              'border-zana-primary'
            }`}>
              <div className="p-4">
                {/* Header */}
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div>
                    <p className="font-bold text-gray-900">
                      {o.customer?.firstName} {o.customer?.lastName}
                    </p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {new Date(o.createdAt ?? Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-1 rounded-full shrink-0 ${STATUS_STYLE[o.status] ?? ''}`}>
                    {t(STATUS_LABEL[o.status] ?? o.status)}
                  </span>
                </div>

                {o.prepMinutes && o.merchant?.deliveryMinutes && (
                  <div className="rounded-xl bg-zana-primary-light px-3 py-2 mb-3">
                    <p className="text-[11px] font-bold text-zana-primary">Customer timing: {o.prepMinutes + o.merchant.deliveryMinutes} min</p>
                    <p className="text-[10px] text-gray-500">Preparation {o.prepMinutes} min · delivery {o.merchant.deliveryMinutes} min</p>
                  </div>
                )}

                {/* Items */}
                <div className="space-y-1 mb-3">
                  {o.items?.map((item: any) => (
                    <div key={item.id} className="flex items-center justify-between text-sm">
                      <span className="text-gray-700">{item.product?.name} <span className="text-gray-400">×{item.quantity}</span>{item.spiceLevel && <span className="ml-1.5 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">🌶 {String(item.spiceLevel).replace('_', ' ').toLowerCase()}</span>}</span>
                      <span className="font-semibold text-gray-900">{((item.price ?? 0) * item.quantity).toLocaleString()} RWF</span>
                    </div>
                  ))}
                </div>

                {o.note && (
                  <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
                    <p className="text-[10px] font-black uppercase tracking-wide text-amber-700">Customer note</p>
                    <p className="mt-0.5 text-sm font-semibold text-gray-900">{o.note}</p>
                  </div>
                )}
                {o.packagingLines?.length > 0 && (
                  <p className="mb-3 text-[11px] text-gray-500">📦 Packaging: {o.packagingLines.map((l: any) => `${l.name} ×${l.quantity}`).join(', ')}</p>
                )}

                {/* Merchant amount: food/products only. Delivery is paid separately by the customer to Zana. */}
                {(() => {
                  const foodTotal = (o.items ?? []).reduce(
                    (sum: number, item: any) => sum + (item.price ?? 0) * (item.quantity ?? 0),
                    0,
                  );
                  return (
                    <div className="border-t border-gray-100 pt-3 mb-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-gray-900">Food total</span>
                        <span className="font-black text-zana-primary">{foodTotal.toLocaleString()} RWF</span>
                      </div>
                      <p className="text-[11px] text-gray-400 mt-1">
                        Delivery fee is paid separately by the customer and is not part of your merchant payment.
                      </p>
                    </div>
                  );
                })()}

                {/* Settlement — only appears once the order has actually delivered */}
                {o.status === 'DELIVERED' && (() => {
                  const settlement = earnings?.settlements.find(s => s.orderId === o.id);
                  if (!settlement) return null;
                  return (
                    <div className="bg-green-50 rounded-xl p-3 mb-3 border border-green-100">
                      <p className="text-xs font-bold text-green-800 mb-2">Settlement</p>
                      <div className="grid grid-cols-3 gap-2 text-[11px]">
                        <div><p className="text-green-600">Gross</p><p className="font-bold text-gray-900">{settlement.grossAmount.toLocaleString()} RWF</p></div>
                        <div><p className="text-green-600">Zana 15%</p><p className="font-bold text-gray-900">−{settlement.commissionAmount.toLocaleString()} RWF</p></div>
                        <div><p className="text-green-600">You receive</p><p className="font-black text-zana-primary">{settlement.merchantNet.toLocaleString()} RWF</p></div>
                      </div>
                      <p className="text-[10px] text-green-700 mt-2">Settlement credited to your Zana wallet.</p>
                    </div>
                  );
                })()}

                {/* Driver handling notice */}
                {isDriverHandling && (
                  <div className="flex items-center gap-2 bg-cyan-50 rounded-xl px-3 py-2.5 mb-3">
                    <Truck size={14} className="text-cyan-600 shrink-0" />
                    <p className="text-xs text-cyan-700 font-semibold">
                      {o.status === 'READY_FOR_PICKUP'
                        ? (o.delivery?.status === 'COURIER_ASSIGNED'
                            ? (o.delivery.driver?.user?.firstName ? `${o.delivery.driver.user.firstName} has been assigned to collect this order.` : 'A Zana driver has been assigned to collect this order.')
                            : o.delivery?.status === 'PICKED_UP'
                              ? 'The driver has picked up this order and is on the way to your customer.'
                              : o.delivery
                                ? 'Your order is ready. Zana is arranging a driver for pickup.'
                                : 'The delivery request is not visible yet. Please contact Zana support.')
                        : t('Driver is delivering to your customer.')}
                    </p>
                  </div>
                )}

                {/* Action button — only for merchant-controlled statuses */}
                {action && !isDone && (
                  <button
                    onClick={() => advance(o.id, action.next)}
                    disabled={advancing === o.id}
                    className="w-full bg-zana-primary text-white font-bold py-3 rounded-xl text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {advancing === o.id ? (
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <><ChevronRight size={15} /> {t(action.label)}</>
                    )}
                  </button>
                )}

                {o.status === 'PENDING' && (
                  <button
                    onClick={() => setDeclining(o.id)}
                    className="w-full mt-2 text-xs text-gray-400 hover:text-red-500 py-1"
                  >
                    Decline order
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {declining && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/40 sm:items-center sm:justify-center" onClick={() => !declineBusy && setDeclining(null)}>
          <div className="w-full rounded-t-3xl bg-white p-5 sm:max-w-md sm:rounded-3xl" onClick={e => e.stopPropagation()}>
            <p className="text-base font-black text-gray-900">{t('Why are you declining?')}</p>
            <p className="mt-1 text-xs text-gray-500">{t('The customer is told the reason and refunded automatically.')}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {['An item is out of stock', 'We are too busy', 'We are closing soon', 'Cannot deliver to that area'].map(r => (
                <button key={r} onClick={() => setDeclineReason(r)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${declineReason === r ? 'border-zana-primary bg-zana-primary-light text-zana-primary' : 'border-gray-200 text-gray-600'}`}>{t(r)}</button>
              ))}
            </div>
            <input value={declineReason} onChange={e => setDeclineReason(e.target.value)} maxLength={120} placeholder={t('Or write a reason')} className="mt-3 w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm" />
            <div className="mt-4 flex gap-2">
              <button onClick={() => setDeclining(null)} disabled={declineBusy} className="flex-1 rounded-xl border border-gray-200 py-3 text-sm font-semibold text-gray-600">{t('Keep order')}</button>
              <button onClick={confirmDecline} disabled={declineBusy || !declineReason.trim()} className="flex-1 rounded-xl bg-red-500 py-3 text-sm font-bold text-white disabled:opacity-50">{declineBusy ? '…' : t('Decline order')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
