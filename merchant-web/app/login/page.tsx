'use client';

import { useState } from 'react';
import { useLang } from '../../lib/LangContext';
import { ZanaMark } from '../../components/ZanaLogo';
import { useRouter } from 'next/navigation';
import { Mail, Lock, Loader2, Eye, EyeOff } from 'lucide-react';
import { login } from '../../lib/api/merchant';
import { ApiError } from '../../lib/api/client';
import RememberedSignIn from '../../components/RememberedSignIn';

// A password copied from WhatsApp, email or a notes app often carries a trailing space, a line break
// or invisible characters that look fine on screen but make the sign-in fail.
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const cleanPassword = (value: string) => value.replace(INVISIBLE, '').replace(/^[\s\u00A0]+|[\s\u00A0]+$/g, '');

export default function LoginPage() { const {t}=useLang();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Merchants and market agents both sign in here, then land on whichever
  // dashboard fits their role.
  const enter = ({ user }: { user: { role: string; mustChangePassword?: boolean } }) => {
    if (user.mustChangePassword) { router.replace('/change-password'); return; }
    if (user.role === 'AGENT') { router.push('/agent'); return; }
    if (user.role !== 'MERCHANT') { setError('This account is not a merchant or agent account.'); return; }
    router.push('/');
  };

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      setError('Please enter your email and password.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const cleaned = cleanPassword(password);
      try {
        enter(await login(email.trim(), cleaned, remember));
      } catch (first) {
        // Exactly what was typed is the fallback, for a password that really does start or end with a space.
        if (cleaned === password) throw first;
        enter(await login(email.trim(), password, remember));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid email or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center gap-2 mb-8 justify-center">
          <ZanaMark size={40} />
          <div>
            <p className="font-bold text-gray-900 text-lg leading-tight">{t("Zana Business")}</p>
            <p className="text-xs text-gray-500">{t("Merchant Portal")}</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
          <h1 className="text-lg font-bold text-gray-900 mb-1">{t("Sign in")}</h1>
          <p className="text-sm text-gray-500 mb-6">{t("Sign in")} as a merchant or market agent</p>

          <div className="mb-4"><RememberedSignIn onSignedIn={enter} /></div>

          <div className="space-y-4">
            {/* Email */}
            <div>
              <label className="text-xs font-medium text-gray-600 block mb-1.5">{t("Email address")}</label>
              <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2.5 focus-within:ring-2 focus-within:ring-zana-primary/30 focus-within:border-zana-primary transition-all">
                <Mail size={16} className="text-gray-400 shrink-0" />
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  placeholder="business@example.com"
                  autoComplete="email"
                  className="flex-1 text-sm outline-none bg-transparent"
                />
              </div>
            </div>

            {/* {t("Password")} */}
            <div>
              <label className="text-xs font-medium text-gray-600 block mb-1.5">{t("Password")}</label>
              <div className="flex items-center gap-2 border border-gray-200 rounded-xl px-3 py-2.5 focus-within:ring-2 focus-within:ring-zana-primary/30 focus-within:border-zana-primary transition-all">
                <Lock size={16} className="text-gray-400 shrink-0" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  onPaste={e => {
                    const pasted = e.clipboardData.getData('text');
                    const cleaned = cleanPassword(pasted);
                    if (cleaned !== pasted) { e.preventDefault(); setPassword(cleaned); }
                  }}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  onKeyDown={e => e.key === 'Enter' && handleLogin()}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  className="flex-1 text-sm outline-none bg-transparent"
                />
                <button onClick={() => setShowPassword(v => !v)} className="text-gray-400 hover:text-gray-600">
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <label className="mt-4 flex items-center gap-2 text-sm font-semibold text-gray-600">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4" />
            Keep me signed in on this device
          </label>

          {error && (
            <div className="mt-4 bg-red-50 border border-red-100 rounded-lg px-3 py-2.5">
              <p className="text-xs text-red-600">{error}</p>
            </div>
          )}

          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full mt-5 bg-zana-primary text-white font-semibold py-3 rounded-xl flex items-center justify-center gap-2 disabled:opacity-40 hover:bg-zana-primary-dark transition-colors"
          >
            {loading ? <Loader2 size={16} className="animate-spin" /> : null}
            {loading ? 'Signing in…' : t("Sign in")}
          </button>

          <div className="flex flex-col gap-1 mt-3 items-center">
          <button onClick={() => router.push('/forgot-password')} className="text-sm text-gray-500 py-1.5">
            Forgot your password?
          </button>
        </div>
        <div className="mt-5 border-t border-gray-100 pt-5 text-center">
          <p className="text-sm text-gray-500">New to Zana Business?</p>
          <button
            type="button"
            onClick={() => router.push('/register')}
            className="mt-2 w-full rounded-xl border border-zana-primary px-4 py-3 text-sm font-bold text-zana-primary transition-colors hover:bg-zana-primary/5"
          >
            Create a merchant account
          </button>
          <p className="mt-3 text-xs text-gray-400">Register your restaurant or shop. New accounts are reviewed before going live.</p>
        </div>
        </div>

        <p className="text-xs text-gray-400 text-center mt-4">
          {t("Demo: merchant@zana.rw / merchant123")}
        </p>
      </div>
    </div>
  );
}
