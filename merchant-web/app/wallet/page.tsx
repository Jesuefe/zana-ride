'use client';

import { useEffect, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Loader2, Check, X } from 'lucide-react';
import { useLang } from '../../lib/LangContext';
import Topbar from '../../components/Topbar';
import { fetchWallet, ApiWallet, withdrawWallet, fetchMerchantPayoutAccount, requestMerchantPayoutOtp, verifyMerchantPayoutOtp, MerchantPayoutAccount } from '../../lib/api/merchant';
import WithdrawPin, { pinMessage } from '../../components/WithdrawPin';

export default function WalletPage() { const {t}=useLang();
  const [wallet, setWallet] = useState<ApiWallet | null>(null);
  const [loading, setLoading] = useState(true);
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [amount, setAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [pin, setPin] = useState('');
  const [fee, setFee] = useState(300);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');
  const [payout, setPayout] = useState<MerchantPayoutAccount | null>(null);
  const [payoutPhone, setPayoutPhone] = useState('');
  const [payoutProvider, setPayoutProvider] = useState('MTN_MOMO');
  const [payoutCode, setPayoutCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payoutMessage, setPayoutMessage] = useState('');

  const load = () => { fetchWallet().then(setWallet).catch(() => {}).finally(() => setLoading(false)); fetchMerchantPayoutAccount().then(setPayout).catch(() => {}); };
  useEffect(() => { load(); const timer = window.setInterval(load, 15000); return () => window.clearInterval(timer); }, []);

  const handleWithdraw = async () => {
    const amt = Number(amount);
    if (!Number.isInteger(amt) || amt < 1) { setError('Enter a valid amount.'); return; }
    if (!payout?.locked) { setError('Verify your payout account before withdrawing.'); return; }
    if (amt + fee > (wallet?.balance ?? 0)) { setError(t('Insufficient balance')); return; }
    if (pin.length !== 6) { setError('Enter your 6-digit withdrawal PIN.'); return; }
    
    setWithdrawing(true); setError('');
    try {
      await withdrawWallet(amt, pin); setPin('');
      setSuccess(`${amt.toLocaleString()} RWF withdrawal submitted`);
      setAmount(''); setShowWithdraw(false);
      load();
    } catch (e: any) {
      setError(pinMessage(e) ?? e.message ?? t('Withdrawal failed'));
    } finally { setWithdrawing(false); }
  };

  return (
    <>
      <Topbar title={t("Wallet")} />
      <div className="p-6 space-y-5 max-w-2xl">
        <div className="bg-zana-primary-dark text-white rounded-2xl p-6">
          <p className="text-white/60 text-sm">{t('Available balance')}</p>
          <p className="text-4xl font-black mt-1">{loading ? '…' : (wallet?.balance ?? 0).toLocaleString()} RWF</p>
          <button disabled={loading || !payout?.locked || (wallet?.balance ?? 0) < 1000} onClick={() => { setError(''); setShowWithdraw(true); }} className="mt-4 flex items-center gap-2 bg-zana-secondary text-gray-900 font-bold text-sm px-5 py-2.5 rounded-xl"><ArrowUpRight size={16} /> Withdraw to MoMo</button>
        </div>
        <section className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
          <div><h2 className="font-bold text-gray-900">Merchant payout account</h2><p className="text-xs text-gray-500 mt-1">Verify the mobile-money number that should receive withdrawals. This can be set only once.</p></div>
          {payout?.locked ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-4"><p className="text-sm font-bold text-emerald-800">Verified and permanently locked</p><p className="text-sm text-gray-700 mt-1">{payout.provider === 'MTN_MOMO' ? 'MTN MoMo' : 'Airtel Money'} · {payout.phone}</p><p className="text-xs text-gray-500 mt-1">For an exceptional change, contact Zana Support for review and fresh OTP verification.</p></div>
          ) : (
            <div className="space-y-3">
              <div><label className="block text-xs font-semibold text-gray-600 mb-1">Mobile-money provider</label><select value={payoutProvider} disabled={otpSent || payoutBusy} onChange={e => setPayoutProvider(e.target.value)} className="w-full border border-gray-200 rounded-xl px-3 py-3 text-sm bg-white"><option value="MTN_MOMO">MTN MoMo</option><option value="AIRTEL_MONEY">Airtel Money</option></select></div>
              <div><label className="block text-xs font-semibold text-gray-600 mb-1">Payout phone number</label><input value={payoutPhone} disabled={otpSent || payoutBusy} onChange={e => setPayoutPhone(e.target.value)} placeholder="078 XXX XXXX" className="w-full border border-gray-200 rounded-xl px-3 py-3 text-sm" /></div>
              {!otpSent ? <button disabled={payoutBusy || !payoutPhone.trim()} onClick={async () => { setPayoutBusy(true); setPayoutMessage(''); try { await requestMerchantPayoutOtp(payoutPhone, payoutProvider); setOtpSent(true); setPayoutMessage('Verification code sent to the payout number.'); } catch (e: any) { setPayoutMessage(e.message || 'Could not send verification code.'); } finally { setPayoutBusy(false); } }} className="w-full rounded-xl bg-zana-primary text-white font-bold py-3 disabled:opacity-50">{payoutBusy ? 'Sending…' : 'Send verification code'}</button> : <>
                <div><label className="block text-xs font-semibold text-gray-600 mb-1">6-digit verification code</label><input value={payoutCode} onChange={e => setPayoutCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="Enter OTP" className="w-full border border-gray-200 rounded-xl px-3 py-3 text-sm tracking-widest" /></div>
                <button disabled={payoutBusy || payoutCode.length !== 6} onClick={async () => { setPayoutBusy(true); setPayoutMessage(''); try { const saved = await verifyMerchantPayoutOtp(payoutCode); setPayout(saved); setOtpSent(false); setPayoutCode(''); setPayoutMessage('Payout account verified and locked.'); } catch (e: any) { setPayoutMessage(e.message || 'Verification failed.'); } finally { setPayoutBusy(false); } }} className="w-full rounded-xl bg-zana-primary text-white font-bold py-3 disabled:opacity-50">{payoutBusy ? 'Verifying…' : 'Verify and lock payout account'}</button>
              </>}
              {payoutMessage && <p className="text-xs text-gray-600">{payoutMessage}</p>}
              <p className="text-[11px] text-gray-400">A different number from your login number is allowed. Failed or expired codes do not use up your one-time setup.</p>
            </div>
          )}
        </section>
        {success && <div className="bg-green-50 border border-green-200 rounded-xl p-3 flex items-center gap-2 text-green-800 text-sm"><Check size={15} /> {success}</div>}
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100"><p className="font-bold text-gray-900">{t('Transaction History')}</p></div>
          {!wallet?.transactions?.length ? <p className="text-sm text-gray-400 text-center py-8">{t('No transactions yet.')}</p> :
            <div className="divide-y divide-gray-50">{wallet.transactions.map((t: any) => (
              <div key={t.id} className="flex items-center gap-3 px-5 py-3">
                <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${t.amount > 0 ? 'bg-green-100' : 'bg-red-50'}`}>
                  {t.amount > 0 ? <ArrowDownLeft size={16} className="text-green-600" /> : <ArrowUpRight size={16} className="text-red-500" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{t.description ?? (t.amount > 0 ? 'Credit' : 'Withdrawal')}</p>
                  <p className="text-xs text-gray-400">{new Date(t.createdAt).toLocaleString()} · Balance after {Number(t.balanceAfter ?? 0).toLocaleString()} RWF</p>
                  {t.reference && <p className="text-[10px] text-gray-300 truncate">Ref: {t.reference}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-bold text-sm ${t.amount > 0 ? 'text-green-600' : 'text-red-500'}`}>{t.amount > 0 ? '+' : ''}{t.amount?.toLocaleString()} RWF</p>
                  <span className={`inline-block mt-1 text-[9px] font-bold px-2 py-0.5 rounded-full ${t.status === 'COMPLETED' ? 'bg-green-50 text-green-700' : t.status === 'FAILED' ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-700'}`}>{t.status}</span>
                </div>
              </div>
            ))}</div>}
        </div>
      </div>
      {showWithdraw && <div className="fixed inset-0 z-50 flex items-end bg-black/50"><div className="w-full bg-white rounded-t-3xl p-6">
        <div className="flex items-center justify-between mb-5"><h2 className="font-black text-lg text-gray-900">{t('Withdraw Funds')}</h2><button onClick={() => { setShowWithdraw(false); setError(''); }}><X size={20} className="text-gray-400" /></button></div>
        <p className="text-xs text-gray-400 mb-4">Available: <strong>{(wallet?.balance ?? 0).toLocaleString()} RWF</strong> · Fee: {fee.toLocaleString()} RWF per withdrawal</p>
        <div className="space-y-3">
          <div><label className="text-xs font-semibold text-gray-500 block mb-1.5">{t('Amount (RWF)')}</label><input value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g,''))} placeholder="e.g. 5000" inputMode="numeric" className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-zana-primary/30" /></div>
          <WithdrawPin pin={pin} setPin={setPin} onStatus={st => setFee(st.fee)} />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <button onClick={handleWithdraw} disabled={withdrawing || pin.length !== 6} className="w-full bg-zana-primary text-white font-black py-4 rounded-2xl disabled:opacity-40 flex items-center justify-center gap-2">{withdrawing ? <><Loader2 size={16} className="animate-spin" /> {t('Processing...')}</> : 'Withdraw'}</button>
        </div>
      </div></div>}
    </>
  );
}