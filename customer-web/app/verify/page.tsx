'use client';

import { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { verifyPhone, resendVerification } from '../../lib/api/auth';
import { ApiError, clearToken } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';
import ZanaLoading from '../../components/ZanaLoading';

function VerifyForm() {
  const { t } = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const phone = params.get('phone') ?? '';
  const email = params.get('email') ?? '';
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // How the current code was delivered. Empty when we don't know (for example
  // after reopening the app), so the page doesn't claim a channel.
  const [channel, setChannel] = useState(params.get('via') ?? '');
  const [cooldown, setCooldown] = useState(0);
  const [resendNotice, setResendNotice] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      await verifyPhone(code);
      router.push('/waitlist');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Invalid code.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async (viaEmail: boolean) => {
    setResendNotice('');
    setError(null);
    try {
      const result = await resendVerification(viaEmail);
      if (!result.sent) throw new Error('not sent');
      setChannel(result.channel ?? '');
      setCode('');
      setResendNotice(result.channel === 'whatsapp'
        ? `${t('Code sent on WhatsApp to')} ${phone}.`
        : `${t('Code sent to')} ${result.channel === 'email' ? email || t('your email') : phone}.`);
      setCooldown(30);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('Could not send a new code.'));
    }
  };

  // The only way out of this screen: sign out of the unverified account.
  const handleCancel = () => {
    clearToken();
    router.replace('/signup');
  };

  const description = channel === 'whatsapp'
    ? `${t('Sent on WhatsApp to')} ${phone}`
    : channel === 'email'
      ? `${t('Sent by email to')} ${email || t('your email')}`
      : t('Enter the six-digit code we sent you.');

  return (
    <div className="zana-page-enter zana-auth-page p-6">
      <h1 className="text-2xl font-bold text-gray-900">{t('Verify your number')}</h1>
      <p className="text-sm text-zana-muted mt-1">{description}</p>

      <input
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        placeholder="••••••"
        inputMode="numeric"
        autoFocus
        className="w-full mt-6 border border-zana-border rounded-lg px-4 py-3 text-center text-2xl tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
      />

      {error && <p className="text-xs text-zana-error mt-3">{error}</p>}
      {resendNotice && <p className="text-xs text-green-600 mt-3">{resendNotice}</p>}

      <button
        disabled={code.length !== 6 || loading}
        onClick={handleVerify}
        className="w-full mt-6 bg-zana-primary text-white font-semibold py-3 rounded-lg disabled:opacity-40 hover:bg-zana-primary-dark transition-colors"
      >
        {loading ? t('Verifying…') : t('Verify')}
      </button>

      <button
        type="button"
        onClick={handleCancel}
        disabled={loading}
        className="w-full mt-3 border border-zana-border text-gray-900 font-semibold py-3 rounded-lg disabled:opacity-40"
      >
        {t('Cancel')}
      </button>

      <div className="flex items-center justify-between gap-3 mt-4">
        <button
          onClick={() => handleResend(channel === 'email' && !!email)}
          disabled={cooldown > 0}
          className="text-xs text-gray-400 disabled:opacity-50"
        >
          {cooldown > 0 ? `${t('Resend in')} ${cooldown}s` : t('Resend code')}
        </button>
        {channel === 'email' ? (
          <button onClick={() => handleResend(false)} disabled={cooldown > 0} className="text-xs font-semibold text-zana-primary disabled:opacity-50">
            {t('Try WhatsApp again')}
          </button>
        ) : (
          <button onClick={() => handleResend(true)} className="text-xs font-semibold text-zana-primary">
            {t('Email me the code instead')}
          </button>
        )}
      </div>
      {channel === 'email' && <p className="text-xs text-gray-400 mt-3">{t('Check your spam folder if it isn’t in your inbox.')}</p>}
    </div>
  );
}

export default function VerifyPage() {
  return (
    <Suspense fallback={<ZanaLoading label="Loading your ZANA experience" />}>
      <VerifyForm />
    </Suspense>
  );
}
