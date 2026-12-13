'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';

const API = 'https://zana.ajumalink.com/api/v1/waitlist';
type Channel = 'WHATSAPP' | 'SMS';

export default function WaitlistPage() {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('+250');
  const [city, setCity] = useState('Kigali');
  const [channel, setChannel] = useState<Channel>('WHATSAPP');
  const [consent, setConsent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ referralCode: string; alreadyJoined: boolean } | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const referral = useMemo(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('ref') || '', []);

  useEffect(() => {
    fetch(API + '/count').then(r => r.ok ? r.json() : null).then(d => { if (typeof d?.count === 'number') setCount(d.count); }).catch(() => {});
  }, []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const response = await fetch(API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, phone: phone.replace(/[\s()-]/g, ''), city, preferredNotificationChannel: channel, referralCode: referral || undefined, marketingConsent: consent }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(Array.isArray(data.message) ? data.message[0] : data.message || 'We could not add you right now. Please try again.');
      setResult({ referralCode: data.referralCode, alreadyJoined: !!data.alreadyJoined });
      setCount(c => c === null ? null : c + (data.alreadyJoined ? 0 : 1));
    } catch (e) { setError(e instanceof Error ? e.message : 'Connection error. Please try again.'); }
    finally { setBusy(false); }
  }

  const inviteUrl = typeof window === 'undefined' || !result ? '' : window.location.origin + '/waitlist?ref=' + result.referralCode;
  async function share() {
    if (!inviteUrl) return;
    const text = 'Join me on the Zana Ride waitlist. Get early access when Zana launches in Kigali: ' + inviteUrl;
    if (navigator.share) await navigator.share({ title: 'Join the Zana waitlist', text, url: inviteUrl });
    else await navigator.clipboard.writeText(text);
  }

  return (
    <main className="waitlist-page">
      <header className="waitlist-nav"><a href="/" aria-label="Zana home"><img src="/zana-mark.png" alt="Zana" /></a><span>PRE-LAUNCH · KIGALI</span></header>
      <section className="waitlist-hero">
        <div className="waitlist-copy">
          <p className="waitlist-eyebrow"><i /> THE CITY IS ABOUT TO MOVE</p>
          <h1>Be first.<br /><em>Move with Zana.</em></h1>
          <p className="waitlist-lede">Rides, deliveries, food and everyday shopping — all coming together in one app. Join the waitlist and get your early-access invitation before launch.</p>
          <div className="waitlist-proof"><span>01 <b>Join the list</b></span><span>02 <b>Invite your people</b></span><span>03 <b>Get early access</b></span></div>
          {count !== null && <p className="waitlist-count"><strong>{count.toLocaleString()}</strong> {count === 1 ? 'person is' : 'people are'} on the list</p>}
        </div>
        <div className="waitlist-card">
          {result ? (
            <div className="waitlist-success" role="status">
              <div className="waitlist-check">✓</div>
              <p className="waitlist-eyebrow">{result.alreadyJoined ? 'YOU’RE ALREADY ON THE LIST' : 'YOU’RE ON THE LIST'}</p>
              <h2>Your place is saved.</h2>
              <p>We’ll contact you on {channel === 'WHATSAPP' ? 'WhatsApp' : 'SMS'} when early access opens in {city}.</p>
              <div className="referral-code"><small>YOUR INVITE CODE</small><strong>{result.referralCode}</strong></div>
              <button className="waitlist-submit" onClick={share} type="button">Invite friends <span>↗</span></button>
              <a className="waitlist-home" href="/">Back to Zana</a>
            </div>
          ) : (
            <>
              <div className="waitlist-card-head"><span>EARLY ACCESS</span><span>✳</span></div>
              <h2>Save your place.</h2>
              <p className="waitlist-card-intro">It takes less than a minute.</p>
              <form onSubmit={submit} className="waitlist-form">
                <label>Your name<input value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Full name" minLength={2} maxLength={100} required autoComplete="name" /></label>
                <label>Phone number<input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+250 7xx xxx xxx" type="tel" required autoComplete="tel" /></label>
                <label>Where are you based?<select value={city} onChange={e => setCity(e.target.value)}><option>Kigali</option><option>Huye</option><option>Musanze</option><option>Rubavu</option><option>Other Rwanda</option></select></label>
                <fieldset><legend>Where should we send your updates?</legend>
                  <div className="waitlist-channel">
                    <button type="button" className={channel === 'WHATSAPP' ? 'selected' : ''} onClick={() => setChannel('WHATSAPP')}>WhatsApp <small>Default</small></button>
                    <button type="button" className={channel === 'SMS' ? 'selected' : ''} onClick={() => setChannel('SMS')}>SMS <small>Text message</small></button>
                  </div>
                </fieldset>
                <label className="waitlist-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} required /> I agree to receive Zana launch and early-access updates. I can opt out at any time.</label>
                {error && <p className="waitlist-error" role="alert">{error}</p>}
                <button className="waitlist-submit" disabled={busy || !consent}>{busy ? 'Saving your place…' : 'Join the waitlist'} <span>↗</span></button>
                <small className="waitlist-privacy">Your details are used for Zana launch updates and handled under our <a href="/privacy">Privacy Policy</a>.</small>
              </form>
            </>
          )}
        </div>
      </section>
      <section className="waitlist-bottom"><span>MADE FOR KIGALI, RWANDA</span><p>Your everyday, connected.</p><a href="/">Explore Zana ↗</a></section>
    </main>
  );
}
