'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus, ArrowDownLeft, ArrowUpRight, X, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { fetchWallet, initiateMomoTopUp, checkMomoTopUpStatus } from '../../lib/api/trips';
import { fetchMe } from '../../lib/api/auth';
import { ApiError, api } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';

type WalletData = {
  balance: number;
  transactions: { id: string; amount: number; reference: string | null; description?: string; balanceBefore?: number; balanceAfter?: number; createdAt: string; status: string }[];
};

type TopUpStage = 'form' | 'otp' | 'waiting' | 'success' | 'failed';

export default function WalletPage() {
  const { t } = useLang();
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [showTopUp, setShowTopUp] = useState(false);
  const [stage, setStage] = useState<TopUpStage>('form');
  const [phone, setPhone] = useState('');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [registeredPhone, setRegisteredPhone] = useState('');
  const [otpPinId, setOtpPinId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ id: string; phone: string }[]>([]);
  const [adding, setAdding] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [slow, setSlow] = useState(false);
  const timers = useRef<ReturnType<typeof setInterval>[]>([]);
  useEffect(() => () => { timers.current.forEach(clearInterval); }, []);

  const loadWallet = () => fetchWallet().then(setWallet).catch(() => {}).finally(() => setWalletLoading(false));

  const loadSaved = () => api.get<{ id: string; phone: string }[]>('/wallet/saved-numbers').then(r => { setSaved(r); if (r.length === 0) setAdding(true); else setPhone(p => p || r[0].phone); }).catch(() => {});
  useEffect(() => { loadSaved(); }, []);

  useEffect(() => {
    loadWallet();
    fetchMe().then((u: any) => setRegisteredPhone(u.phone ?? '')).catch(() => {});
  }, []);

  const watchTopUp = (ref: string) => {
    setStage('waiting'); setElapsed(0); setSlow(false);
    timers.current.forEach(clearInterval); timers.current = [];
    const tick = setInterval(() => setElapsed(e => e + 1), 1000);
    const stop = () => { clearInterval(interval); clearInterval(tick); };
    const interval = setInterval(async () => {
      try {
        const status = await checkMomoTopUpStatus(ref);
        if (status.status === 'completed') { stop(); setStage('success'); loadWallet(); }
        else if (status.status === 'failed') { stop(); setStage('failed'); }
      } catch { /* keep polling */ }
    }, 3000);
    timers.current.push(interval, tick);
    // After 3 minutes stop watching. The server keeps checking and credits the wallet on its own.
    setTimeout(() => { stop(); setSlow(true); }, 180000);
  };

  // Step 1 asks to charge the number. If the payment provider needs to confirm
  // the number first, it texts a code and we move to the code screen (step 2).
  const handleStartTopUp = async (withCode = false) => {
    setError(null);
    if (!phone.trim() || !/^\+?[0-9]{9,15}$/.test(phone.trim())) {
      setError(t('Enter a valid mobile money number.'));
      return;
    }
    setBusy(true);
    try {
      const res = await initiateMomoTopUp(
        phone.trim(),
        Number(amount),
        withCode ? { pinId: otpPinId, pin: otpCode.trim() } : undefined,
      );
      if (res.otpRequired && res.pinId) {
        setOtpPinId(res.pinId);
        setOtpCode('');
        setStage('otp');
        return;
      }
      if (res.ref) watchTopUp(res.ref);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not reach the payment provider.'));
    } finally {
      setBusy(false);
    }
  };

  const closeModal = () => {
    setShowTopUp(false);
    setStage('form');
    setPhone('');
    setAmount('');
    setOtpPinId('');
    setOtpCode('');
    setError(null);
  };

  return (
    <div className="zana-wallet-page zana-wallet-screen zana-page-enter min-h-screen bg-gray-50 p-4 pb-28 sm:p-6">
      <div className="zana-wallet-heading mb-5"><p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-zana-primary">ZANA PAYMENTS</p><div className="mt-1 flex items-end justify-between gap-3"><div><h1 className="text-2xl font-black tracking-tight text-gray-950">{t('Wallet')}</h1><p className="mt-1 text-sm text-gray-500">{t('Available balance')}</p></div></div></div>

      <div className="zana-wallet-balance zana-wallet-balance-card rounded-[28px] p-6 text-white sm:p-8">
        <div className="zana-wallet-card-topline"><span className="zana-wallet-eyebrow">{t('Available balance')}</span><span className="zana-wallet-card-mark">Z</span></div>
        <p className="zana-wallet-amount mt-3 text-4xl font-black tracking-tight sm:text-5xl">{walletLoading ? <span className="zana-loading-skeleton inline-block h-9 w-32 rounded-lg align-middle sm:h-11" /> : wallet ? wallet.balance.toLocaleString() : '—'} <span>RWF</span></p>
        <p className="zana-wallet-card-note">{t('Pay with your Zana Wallet')}</p>
        <div className="zana-wallet-actions">
          <button
            onClick={() => { setStage('form'); setShowTopUp(true); }}
            className="zana-wallet-primary-action flex items-center justify-center gap-2 text-sm font-extrabold transition-transform active:scale-[0.98]"
          >
            <Plus size={16} /> {t('Top Up')}
          </button>
          <a href="/wallet/refunds" className="mt-3 block text-center text-xs font-semibold text-white/80 underline">{t('Refund a top-up')}</a>
        </div>
      </div>

      <div className="zana-transactions-heading mb-3 mt-8"><div><h2 className="text-lg font-black tracking-tight text-gray-900">{t('Recent transactions')}</h2><p className="mt-1 text-xs text-gray-500">{t('Available balance')}</p></div><span className="zana-transaction-count">{wallet?.transactions.length ?? 0}</span></div>
      <div className="zana-transactions-list space-y-2">
        {walletLoading && <div className="space-y-2" role="status" aria-label={t('Loading transactions')}>{[0, 1, 2].map((item) => <div key={item} className="flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4"><div className="zana-loading-skeleton h-10 w-10 rounded-xl" /><div className="flex-1 space-y-2"><div className="zana-loading-skeleton h-3 w-2/3 rounded-full" /><div className="zana-loading-skeleton h-2.5 w-1/3 rounded-full" /></div><div className="zana-loading-skeleton h-4 w-16 rounded-full" /></div>)}</div>}
        {wallet && wallet.transactions.length === 0 && <p className="text-sm text-zana-muted">{t('No transactions yet.')}</p>}
        {!walletLoading && !wallet && <p className="text-sm text-zana-muted">{t('Could not load wallet details. Please try again.')}</p>}
        {wallet?.transactions.map((tx: any) => {
          const isCredit = tx.amount > 0;
          const isDebit = tx.amount < 0;
          const isInfo = tx.amount === 0; // cash/momo rides — recorded for history but no balance change
          return (
            <div key={tx.id} className="zana-transaction-row flex items-center gap-3 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
              <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                isCredit ? 'bg-green-50 text-green-600' :
                isDebit ? 'bg-red-50 text-red-500' :
                'bg-gray-100 text-gray-500'
              }`}>
                {isCredit ? <ArrowDownLeft size={15} /> : isDebit ? <ArrowUpRight size={15} /> : <span className="text-xs font-bold">✓</span>}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-900 truncate">
                  {tx.description ?? (isCredit ? t('Top up') : isDebit ? t('Payment') : t('Ride recorded'))}
                </p>
                <p className="text-xs text-zana-muted">
                  {new Date(tx.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  {tx.status === 'PENDING' && ` · ${t('Pending')}`}
                </p>
              </div>
              <div className="text-right shrink-0">
                <span className={`text-sm font-bold ${isCredit ? 'text-green-600' : isDebit ? 'text-red-500' : 'text-gray-500'}`}>
                  {isCredit ? '+' : ''}{tx.amount.toLocaleString()} RWF
                </span>
                {isInfo && <p className="text-[10px] text-gray-400">{t('No charge')}</p>}
                {(isCredit || isDebit) && tx.balanceAfter !== undefined && (
                  <p className="text-[10px] text-gray-400">{t('Bal:')} {tx.balanceAfter?.toLocaleString()} RWF</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {showTopUp && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={stage === 'waiting' || stage === 'otp' ? undefined : closeModal} />
          <div className="zana-topup-modal zana-wallet-modal relative w-full rounded-t-[28px] bg-white p-6 sm:max-w-sm sm:rounded-[28px] animate-fade-slide-up">
            {stage === 'form' && (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-lg text-gray-900">{t('Top up with Mobile Money')}</h2>
                  <button onClick={closeModal} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                    <X size={16} />
                  </button>
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-medium text-zana-muted block mb-1.5">{t('Pay from')}</label>
                    <div className="space-y-2">
                      {saved.map(n => (
                        <div key={n.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${phone === n.phone ? 'border-zana-primary bg-zana-primary/5' : 'border-zana-border'}`}>
                          <button type="button" onClick={() => { setPhone(n.phone); setAdding(false); }} className="flex flex-1 items-center gap-2 text-left">
                            <span className={`h-4 w-4 rounded-full border-2 ${phone === n.phone ? 'border-zana-primary bg-zana-primary' : 'border-gray-300'}`} />
                            <span className="text-sm font-semibold text-gray-900">{n.phone}</span>
                          </button>
                          <button type="button" aria-label={t('Remove number')} onClick={async () => { await api.delete(`/wallet/saved-numbers/${n.id}`).catch(() => {}); if (phone === n.phone) setPhone(''); loadSaved(); }} className="rounded-full p-1.5 text-gray-400"><X size={14} /></button>
                        </div>
                      ))}
                      {saved.length < 2 && !adding && (
                        <button type="button" onClick={() => { setAdding(true); setPhone(''); }} className="w-full rounded-xl border border-dashed border-zana-border py-2.5 text-sm font-semibold text-zana-primary">+ {t('Add a number')}</button>
                      )}
                      {adding && (
                        <div className="rounded-xl border border-zana-border p-3">
                          <input
                            value={phone}
                            onChange={(e) => setPhone(e.target.value.replace(/[^0-9+]/g, ''))}
                            inputMode="tel"
                            placeholder={t('Mobile money number')}
                            className="w-full border border-zana-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
                          />
                          <button type="button" disabled={!/^\+?[0-9]{9,15}$/.test(phone.trim())} onClick={async () => {
                            try { const r = await api.post<{ phone: string }>('/wallet/saved-numbers', { phone: phone.trim() }); await loadSaved(); setPhone(r.phone); setAdding(false); setError(null); }
                            catch (e) { setError(e instanceof ApiError && String(e.message).includes('LIMIT') ? t('You can save up to 2 numbers. Remove one first.') : t('Could not save this number.')); }
                          }} className="mt-2 w-full rounded-lg bg-zana-primary/10 py-2 text-sm font-semibold text-zana-primary disabled:opacity-40">{t('Save this number')}</button>
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-zana-muted mt-1.5">{t('Save up to 2 numbers. Tap one to pay from it.')}</p>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-zana-muted block mb-1.5">{t('Amount (RWF)')}</label>
                    <input
                      value={amount}
                      onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
                      placeholder="5000"
                      inputMode="numeric"
                      className="w-full border border-zana-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
                    />
                  </div>
                </div>
                {error && <p className="text-xs text-zana-error mt-3">{error}</p>}
                <button
                  onClick={() => handleStartTopUp(false)}
                  disabled={busy || !phone.trim() || !amount || Number(amount) < 980}
                  className="w-full mt-5 bg-zana-primary text-white font-semibold py-3 rounded-xl disabled:opacity-40 transition-transform active:scale-[0.98]"
                >
                  {t('Request payment')}
                </button>
              </>
            )}

            {stage === 'otp' && (
              <>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-semibold text-lg text-gray-900">{t('Enter the code')}</h2>
                  <button onClick={closeModal} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                    <X size={16} />
                  </button>
                </div>
                <p className="text-sm text-zana-muted">
                  {t('We sent a code by SMS to')} {phone}. {t('Type it here to continue.')}
                </p>
                <input
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 8))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="------"
                  className="w-full mt-4 border border-zana-border rounded-lg px-3 py-3 text-center text-xl tracking-[0.4em] focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
                />
                {error && <p className="text-xs text-zana-error mt-3">{error}</p>}
                <button
                  onClick={() => handleStartTopUp(true)}
                  disabled={busy || otpCode.trim().length < 4}
                  className="w-full mt-5 bg-zana-primary text-white font-semibold py-3 rounded-xl disabled:opacity-40 transition-transform active:scale-[0.98]"
                >
                  {busy ? t('Please wait…') : t('Confirm and pay')}
                </button>
                <button onClick={() => handleStartTopUp(false)} disabled={busy} className="w-full mt-3 text-sm font-semibold text-zana-primary disabled:opacity-40">
                  {t('Send a new code')}
                </button>
              </>
            )}

            {stage === 'waiting' && (
              <div className="text-center py-6">
                {!slow ? <Loader2 size={32} className="animate-spin text-zana-primary mx-auto mb-4" /> : <CheckCircle2 size={32} className="text-zana-primary mx-auto mb-4" />}
                <p className="font-semibold text-gray-900">{slow ? t('Still confirming your payment') : t('Check your phone')}</p>
                <p className="text-sm text-zana-muted mt-1">
                  {slow
                    ? t('This is taking longer than usual. If you approved it, your wallet will be credited automatically.')
                    : <>{t('Approve the')} {Number(amount).toLocaleString()} RWF {t('mobile money request sent to')} {phone}.</>}
                </p>
                {!slow && (
                  <div className="mt-4">
                    <div className="mx-auto h-1.5 w-48 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-zana-primary transition-all" style={{ width: `${Math.min(100, (elapsed / 90) * 100)}%` }} /></div>
                    <p className="mt-2 text-xs text-zana-muted">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')} · {t('Usually under a minute after you approve')}</p>
                  </div>
                )}
                <p className="mt-4 text-xs text-zana-muted">{t('You can close this. Your wallet updates by itself once the payment is confirmed.')}</p>
                <button onClick={() => { closeModal(); loadWallet(); }} className="mt-3 text-sm font-semibold text-zana-primary">{t('Close')}</button>
              </div>
            )}

            {stage === 'success' && (
              <div className="text-center py-6">
                <CheckCircle2 size={40} className="text-zana-success mx-auto mb-4" />
                <p className="font-semibold text-gray-900">{t('Top-up successful')}</p>
                <p className="text-sm text-zana-muted mt-1">{t('Your wallet has been credited.')}</p>
                <button onClick={closeModal} className="mt-5 text-sm font-semibold text-zana-primary">
                  {t('Done')}
                </button>
              </div>
            )}

            {stage === 'failed' && (
              <div className="text-center py-6">
                <XCircle size={40} className="text-zana-error mx-auto mb-4" />
                <p className="font-semibold text-gray-900">{t('Payment failed or was declined')}</p>
                <button onClick={() => setStage('form')} className="mt-5 text-sm font-semibold text-zana-primary">
                  {t('Try again')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
