'use client';

import { useState } from 'react';
import PasswordField from '../../components/PasswordField';
import CountryCodePicker from '../../components/CountryCodePicker';
import { COUNTRIES, DEFAULT_COUNTRY, Country } from '../../lib/countries';
import GoogleSignIn from '../../components/GoogleSignIn';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { register } from '../../lib/api/auth';
import { ApiError } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';
import { isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js';

export default function SignupPage() {
  const { t } = useLang();
  const router = useRouter();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [password, setPassword] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [confirmedAdult, setConfirmedAdult] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid =
    firstName.trim() &&
    lastName.trim() &&
    /\S+@\S+\.\S+/.test(email) &&
    isValidPhoneNumber(phone, country.code) &&
    password.length >= 6 &&
    confirmedAdult &&
    acceptedLegal &&
    marketingConsent;

  // When the number does not fit the selected country, find the country it does fit
  // (a Nigerian 0807… typed under Rwanda, for example) so the person can fix it in one tap.
  const phoneDigits = phone.replace(/\D/g, '');
  const phoneInvalid = phoneDigits.length >= 6 && !isValidPhoneNumber(phone, country.code);
  const suggestedCountry = phoneInvalid
    ? COUNTRIES.find((c) => c.code !== country.code && isValidPhoneNumber(phone, c.code))
    : undefined;

  const handlePhoneInput = (raw: string) => {
    // A pasted international number (+234…) picks its own country.
    if (raw.trim().startsWith('+')) {
      const intl = parsePhoneNumberFromString(raw.trim());
      const match = intl?.country ? COUNTRIES.find((c) => c.code === intl.country) : undefined;
      if (intl && match) {
        setCountry(match);
        setPhone(intl.nationalNumber);
        return;
      }
    }
    setPhone(raw.replace(/\D/g, '').slice(0, Math.max(1, 15 - country.dial.length)));
  };

  const handleSignup = async () => {
    if (!valid || loading) return;
    setLoading(true);
    setError(null);
    try {
      const parsedPhone = parsePhoneNumberFromString(phone, country.code);
      if (!parsedPhone?.isValid()) throw new Error('Enter a valid phone number for the selected country.');
      const fullPhone = parsedPhone.number;
      const { verification } = await register({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        email: email.trim(),
        phone: fullPhone,
        password,
        confirmedAdult: true,
        marketingConsent: true,
      });
      router.push(`/verify?phone=${encodeURIComponent(fullPhone)}&email=${encodeURIComponent(email.trim())}&via=${verification?.sent ? verification.channel ?? '' : ''}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="zana-page-enter zana-auth-page p-6 animate-fade-in">
      <button onClick={() => router.back()} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center mb-4">
        <ArrowLeft size={16} />
      </button>

      <h1 className="text-2xl font-bold text-gray-900">{t('Create your account')}</h1>
      <p className="text-sm text-zana-muted mt-1">{t('Just the basics to get you moving.')}</p>

      <div className="mt-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <input
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            placeholder={t('First name')}
            className="border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
            autoFocus
          />
          <input
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            placeholder={t('Last name')}
            className="border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          />
        </div>
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          placeholder={t('Email address')}
          className="w-full border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
        />
        <div className="flex gap-2 h-[46px]">
          <CountryCodePicker value={country} onChange={setCountry} />
          <input
            value={phone}
            onChange={(e) => handlePhoneInput(e.target.value)}
            placeholder="Phone number"
            inputMode="tel"
            className="flex-1 border border-zana-border rounded-lg px-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          />
        </div>
        {phoneInvalid && (
          <p className="text-xs text-red-600">
            {suggestedCountry ? (
              <>
                This looks like a {suggestedCountry.name} (+{suggestedCountry.dial}) number.{' '}
                <button type="button" onClick={() => setCountry(suggestedCountry)} className="font-bold underline">
                  Use {suggestedCountry.name}
                </button>
              </>
            ) : (
              <>That is not a valid {country.name} (+{country.dial}) number. Check the country and the digits.</>
            )}
          </p>
        )}
        <PasswordField
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={t('Password (min. 6 characters)')}
          autoComplete="new-password"
          className="border border-zana-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-zana-primary/30"
          onKeyDown={(e) => e.key === 'Enter' && valid && handleSignup()}
        />
      </div>

      <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-zana-muted cursor-pointer">
        <input
          type="checkbox"
          checked={confirmedAdult}
          onChange={(e) => setConfirmedAdult(e.target.checked)}
          required
          className="mt-1 h-4 w-4 shrink-0 accent-zana-primary"
        />
        <span>I confirm that I am 18 years old or older.</span>
      </label>

      <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-zana-muted cursor-pointer">
        <input
          type="checkbox"
          checked={marketingConsent}
          onChange={(e) => setMarketingConsent(e.target.checked)}
          required
          className="mt-1 h-4 w-4 shrink-0 accent-zana-primary"
        />
        <span>I agree to receive Zana pre-launch, early-access and launch updates by email and phone (SMS or WhatsApp). I can opt out at any time.</span>
      </label>

      <label className="mt-4 flex items-start gap-2.5 text-xs leading-5 text-zana-muted cursor-pointer">
        <input
          type="checkbox"
          checked={acceptedLegal}
          onChange={(e) => setAcceptedLegal(e.target.checked)}
          required
          className="mt-1 h-4 w-4 shrink-0 accent-zana-primary"
        />
        <span>
          I have read and agree to Zana&apos;s{" "}
          <a href="https://zanaride.rw/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">Terms of Service</a>
          {" "}and{" "}
          <a href="https://zanaride.rw/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">Privacy Policy</a>.
        </span>
      </label>

      {error && <p className="text-xs text-zana-error mt-3">{error}</p>}

      <button
        disabled={!valid || loading}
        onClick={handleSignup}
        className="w-full mt-6 bg-zana-primary text-white font-semibold py-3 rounded-lg disabled:opacity-40 hover:bg-zana-primary-dark transition-colors active:scale-[0.98]"
      >
        {loading ? 'Creating account…' : 'Create Account'}
      </button>

      <GoogleSignIn onSignedIn={() => router.replace('/')} />
      <p className="text-center text-xs text-zana-muted mt-3">Your account stays signed in on this device, so you can return without registering again.</p>

      <p className="text-center text-sm text-zana-muted mt-4">
        Already have an account?{' '}
        <Link href="/login" className="text-zana-primary font-semibold">
          Log in
        </Link>
      </p>
    </div>
  );
}
