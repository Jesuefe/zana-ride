'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { TrendingUp, Truck, Car, Wallet, ArrowDownToLine, Loader2, CheckCircle, AlertCircle, Banknote, History, ShieldCheck, ChevronRight } from 'lucide-react';
import { api } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';
import WithdrawSheet from '../../components/WithdrawSheet';
import CashLimitBanner from '../../components/CashLimitBanner';

type EarningsSummary = {
  todayEarnings: number;
  weekEarnings: number;
  totalEarnings: number;
  totalTrips: number;
  totalDeliveries: number;
  walletBalance: number;
  zanaCommission: number;
  cashCollectedToday: number;
  zanaDue: number;
  netBalance: number;
  recentDebts: { id: string; amount: number; createdAt: string }[];
};

export default function EarningsPage() {
  const { dt } = useLang();
  const router = useRouter();
  const [data, setData] = useState<EarningsSummary | null>(null);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [recent, setRecent] = useState<any[]>([]);
  const [tips, setTips] = useState<{ today: { amount: number; count: number }; week: { amount: number; count: number }; recent: { id: string; amount: number; at: string; from: string }[] } | null>(null);

  // Pay Debt Now — mirrors the exact same initiate/poll pattern already
  // proven on the customer app's MoMo top-up flow.
  const [showSettle, setShowSettle] = useState(false);
  const [settleStage, setSettleStage] = useState<'form' | 'waiting' | 'success' | 'failed'>('form');
  const [settlePhone, setSettlePhone] = useState('');
  const [settleError, setSettleError] = useState('');
  const [otpPinId, setOtpPinId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [needOtp, setNeedOtp] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get<any>('/driver/earnings'),
      api.get<any>('/wallet/me'),
    ]).then(([earnings, wallet]) => {
      setData({
        todayEarnings: earnings.todayEarnings ?? 0,
        weekEarnings: earnings.weekEarnings ?? 0,
        totalEarnings: earnings.totalEarnings ?? 0,
        totalTrips: earnings.totalTrips ?? 0,
        totalDeliveries: Array.isArray(earnings.totalDeliveries) ? earnings.totalDeliveries.length : Number(earnings.totalDeliveries ?? 0),
        walletBalance: wallet.balance ?? 0,
        zanaCommission: earnings.zanaCommission ?? 0,
        cashCollectedToday: earnings.cashCollectedToday ?? 0,
        zanaDue: earnings.zanaDue ?? 0,
        // The wallet is the withdrawal source of truth. Commission/debt
        // settlement has already changed this balance; do not subtract the
        // same debt again for the display.
        netBalance: earnings.netBalance ?? (wallet.balance ?? 0),
        recentDebts: earnings.recentDebts ?? [],
      });
    }).catch(() => {});
  }, []);

  const refreshBalance = async () => {
    const wallet = await api.get<any>('/wallet/me').catch(() => null);
    if (wallet) setData(prev => prev ? { ...prev, walletBalance: wallet.balance, netBalance: wallet.balance } : prev);
    api.get<any[]>('/wallet/history?limit=5').then(setRecent).catch(() => {});
  };
  useEffect(() => { api.get<any[]>('/wallet/history?limit=5').then(setRecent).catch(() => {}); }, []);
  // Tips from riders and customers. Shown only once the driver has received one.
  useEffect(() => { api.get<any>('/tips/mine').then(setTips).catch(() => {}); }, []);

  const fmt = (n: number) => `${n.toLocaleString()} RWF`;

  const handleStartSettle = async () => {
    setSettleError('');
    if (!settlePhone || settlePhone.replace(/\D/g,'').length < 9) {
      setSettleError(dt('Enter a valid phone number')); return;
    }
    try {
      const res = await api.post<any>('/wallet/settle-debt', {
        phone: `+250${settlePhone.replace(/\D/g,'')}`,
        ...(needOtp && otpCode ? { otpPinId, otpPin: otpCode } : {}),
      });
      if (res?.otpRequired) {
        setOtpPinId(res.pinId); setNeedOtp(true); setOtpCode('');
        setSettleError(dt('Enter the code sent to your phone to confirm.'));
        return;
      }
      const ref = res.ref as string;
      setSettleStage('waiting');

      const interval = setInterval(async () => {
        const status = await api.get<{ status: string }>(`/wallet/settle-debt/${ref}/status`);
        if (status.status === 'completed') {
          clearInterval(interval);
          setSettleStage('success');
          const earnings = await api.get<any>('/driver/earnings');
          setData(prev => prev ? {
            ...prev,
            zanaDue: earnings.zanaDue ?? 0,
            recentDebts: earnings.recentDebts ?? [],
          } : prev);
        } else if (status.status === 'failed') {
          clearInterval(interval);
          setSettleStage('failed');
        }
      }, 3000);
    } catch (e: any) {
      setSettleError(e.message ?? dt('Could not reach the payment provider.'));
    }
  };

  const closeSettleModal = () => {
    setShowSettle(false);
    setSettleStage('form');
    setSettlePhone('');
    setSettleError('');
    setNeedOtp(false); setOtpPinId(''); setOtpCode('');
  };

  const bal = data?.walletBalance ?? 0;
  const owe = data?.zanaDue ?? 0;

  return (
    <div className="min-h-screen bg-gray-50 pb-10">
      <div className="bg-zana-primary-dark px-4 pt-12 pb-16">
        <button onClick={() => router.back()} className="text-white/70 text-sm mb-4">{dt("← Back")}</button>
        <p className="text-white/60 text-xs">{dt('Available to withdraw')}</p>
        <p className="text-white text-4xl font-black tracking-tight mt-1">{data ? fmt(bal) : '…'}</p>
        <p className="text-white/50 text-[11px] mt-1">{dt('Your Zana wallet. Market-run pay goes straight to your MoMo.')}</p>
      </div>

      <div className="px-4 -mt-10 space-y-4">
        <div className="bg-white rounded-2xl shadow-sm p-3 grid grid-cols-3 gap-2">
          <button onClick={() => setShowWithdraw(true)} className="flex flex-col items-center gap-1.5 py-2 rounded-xl active:bg-gray-50">
            <span className="w-11 h-11 rounded-full bg-zana-primary text-white flex items-center justify-center"><ArrowDownToLine size={20} /></span>
            <span className="text-xs font-semibold text-gray-800">{dt('Withdraw')}</span>
          </button>
          <Link href="/earnings/history" className="flex flex-col items-center gap-1.5 py-2 rounded-xl active:bg-gray-50">
            <span className="w-11 h-11 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center"><History size={20} /></span>
            <span className="text-xs font-semibold text-gray-800">{dt('History')}</span>
          </Link>
          <Link href="/earnings/security" className="flex flex-col items-center gap-1.5 py-2 rounded-xl active:bg-gray-50">
            <span className="w-11 h-11 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center"><ShieldCheck size={20} /></span>
            <span className="text-xs font-semibold text-gray-800">{dt('PIN & safety')}</span>
          </Link>
        </div>

        <CashLimitBanner />

        {owe > 0 && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
            <p className="text-xs text-amber-700 font-semibold">{dt('Commission due from cash jobs')}</p>
            <p className="text-2xl font-black text-amber-800 mt-0.5">{fmt(owe)}</p>
            <button onClick={() => setShowSettle(true)} className="w-full mt-3 bg-amber-600 text-white font-semibold py-2.5 rounded-xl text-sm">{dt('Pay now with MoMo')}</button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          {[
            { label: dt('Today'), value: data?.todayEarnings, icon: TrendingUp, bg: 'bg-green-50', color: 'text-green-600' },
            { label: dt('This week'), value: data?.weekEarnings, icon: TrendingUp, bg: 'bg-blue-50', color: 'text-blue-600' },
            { label: dt('Cash today'), value: data?.cashCollectedToday, icon: Banknote, bg: 'bg-amber-50', color: 'text-amber-600' },
            { label: dt('All time'), value: data?.totalEarnings, icon: Wallet, bg: 'bg-gray-100', color: 'text-gray-600' },
          ].map(({ label, value, icon: Icon, bg, color }) => (
            <div key={label} className="bg-white rounded-2xl p-4 shadow-sm">
              <span className={`w-8 h-8 rounded-full ${bg} ${color} flex items-center justify-center mb-2`}><Icon size={15} /></span>
              <p className="text-lg font-black text-gray-900">{value !== undefined ? fmt(value) : '…'}</p>
              <p className="text-xs text-gray-500">{label}</p>
            </div>
          ))}
        </div>

        {tips && tips.recent.length > 0 && (
          <div className="bg-white rounded-2xl p-4 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <p className="font-semibold text-gray-900">{dt('Tips')}</p>
              <p className="text-xs text-gray-500">{dt('Today')}: <b className="text-gray-900">{fmt(tips.today.amount)}</b> · {dt('This week')}: <b className="text-gray-900">{fmt(tips.week.amount)}</b></p>
            </div>
            <div className="space-y-2">
              {tips.recent.slice(0, 5).map(r => (
                <div key={r.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-900 truncate">{r.from}</p>
                    <p className="text-[11px] text-gray-400">{new Date(r.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>
                  </div>
                  <p className="text-sm font-bold text-green-600 shrink-0">+{Number(r.amount).toLocaleString()}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-white rounded-2xl p-4 shadow-sm flex gap-8">
          <div className="flex items-center gap-2"><Car size={18} className="text-zana-primary" /><div><p className="text-lg font-black text-gray-900">{data?.totalTrips ?? '…'}</p><p className="text-xs text-gray-500">{dt('Rides')}</p></div></div>
          <div className="flex items-center gap-2"><Truck size={18} className="text-amber-500" /><div><p className="text-lg font-black text-gray-900">{data?.totalDeliveries ?? '…'}</p><p className="text-xs text-gray-500">{dt('Deliveries')}</p></div></div>
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <p className="font-semibold text-gray-900">{dt('Recent activity')}</p>
            <Link href="/earnings/history" className="text-xs font-semibold text-zana-primary flex items-center">{dt('See all')}<ChevronRight size={14} /></Link>
          </div>
          {recent.length === 0 ? <p className="text-sm text-gray-400">{dt('Nothing yet')}</p> : (
            <div className="space-y-3">
              {recent.map((t: any) => (
                <div key={t.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-900 truncate">{t.description || (t.amount > 0 ? dt('Credit') : dt('Debit'))}</p>
                    <p className="text-[11px] text-gray-400">{new Date(t.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</p>
                  </div>
                  <p className={`text-sm font-bold shrink-0 ${t.amount > 0 ? 'text-green-600' : 'text-gray-800'}`}>{t.amount > 0 ? '+' : ''}{Number(t.amount).toLocaleString()}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {data && data.recentDebts.length > 0 && (
          <div className="bg-white rounded-2xl p-4 shadow-sm">
            <p className="font-semibold text-gray-900 mb-3">{dt("Recent Zana due")}</p>
            <div className="space-y-2.5">
              {data.recentDebts.map(d => (
                <div key={d.id} className="flex items-center justify-between">
                  <p className="text-xs text-gray-500">{new Date(d.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</p>
                  <p className="text-sm font-semibold text-amber-700">+{fmt(d.amount)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {showWithdraw && <WithdrawSheet balance={bal} onClose={() => setShowWithdraw(false)} onDone={refreshBalance} />}

      {/* Pay Debt Now — same real, confirmed-through-provider flow as
          withdrawal and top-up, never a driver just claiming they paid. */}
      {showSettle && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={closeSettleModal}>
          <div className="w-full bg-white rounded-t-3xl p-5 pb-8" onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 bg-gray-200 rounded-full mx-auto mb-5" />

            {settleStage === 'form' && (
              <>
                <p className="font-black text-lg text-gray-900 mb-1">{dt("Pay Zana")}</p>
                <p className="text-sm text-gray-500 mb-4">
                  {data ? fmt(data.zanaDue) : '…'} — the full amount currently due
                </p>
                <label className="text-xs font-medium text-gray-500 block mb-1">{dt("MTN / Airtel number")}</label>
                <div className="flex gap-2">
                  <div className="border border-gray-200 rounded-lg px-3 flex items-center text-sm text-gray-500">+250</div>
                  <input
                    value={settlePhone}
                    onChange={e => setSettlePhone(e.target.value.replace(/\D/g,'').slice(0,9))}
                    placeholder={dt('788 123 456')}
                    inputMode="numeric"
                    className="flex-1 border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                  />
                </div>
                {needOtp && (
                  <input value={otpCode} onChange={e => setOtpCode(e.target.value.replace(/\D/g,'').slice(0,8))} inputMode="numeric" placeholder={dt('Code from SMS')}
                    className="mt-3 w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500/30" />
                )}
                {settleError && <p className="text-xs text-red-600 mt-2">{settleError}</p>}
                <button
                  onClick={handleStartSettle}
                  disabled={!settlePhone || (needOtp && !otpCode)}
                  className="w-full mt-4 bg-amber-600 text-white font-semibold py-3 rounded-xl disabled:opacity-40"
                >{dt("Pay now")}</button>
              </>
            )}

            {settleStage === 'waiting' && (
              <div className="flex flex-col items-center py-6">
                <Loader2 size={28} className="animate-spin text-amber-600 mb-3" />
                <p className="font-semibold text-gray-900">{dt("Check your phone")}</p>
                <p className="text-sm text-gray-500 mt-1 text-center">{dt("Approve the MoMo prompt to complete payment")}</p>
              </div>
            )}

            {settleStage === 'success' && (
              <div className="flex flex-col items-center py-6">
                <CheckCircle size={32} className="text-green-600 mb-3" />
                <p className="font-semibold text-gray-900">{dt("Payment received")}</p>
                <p className="text-sm text-gray-500 mt-1">{dt("Your Zana due balance is now settled")}</p>
                <button onClick={closeSettleModal} className="mt-5 text-sm font-semibold text-zana-primary">{dt("Done")}</button>
              </div>
            )}

            {settleStage === 'failed' && (
              <div className="flex flex-col items-center py-6">
                <AlertCircle size={28} className="text-red-600 mb-3" />
                <p className="font-semibold text-gray-900">{dt("Payment didn't go through")}</p>
                <button
                  onClick={() => setSettleStage('form')}
                  className="mt-4 text-sm font-semibold text-amber-600"
                >{dt("Try again")}</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
