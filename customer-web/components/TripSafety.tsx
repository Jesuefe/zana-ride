'use client';

import { useEffect, useState } from 'react';
import { Share2, Mail, Check, KeyRound } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';

type Safety = { pin: string | null; pinRequired: boolean; shareUrl: string | null };

// Pickup PIN (read it to the driver, who must type it to start the ride)
// and a live link to share the trip with someone you trust.
export default function TripSafety({ tripId, status }: { tripId: string; status: string }) {
  const { t } = useLang();
  const [info, setInfo] = useState<Safety | null>(null);
  const [copied, setCopied] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let stop = false;
    let retry: ReturnType<typeof setTimeout>;
    // The ride cannot start without the PIN, so keep trying until it loads.
    const load = () => api.get<Safety>(`/rides/${tripId}/safety`)
      .then(r => { if (!stop) setInfo(r); })
      .catch(() => { if (!stop) retry = setTimeout(load, 4000); });
    load();
    api.get<{ contact: { email?: string } | null }>('/users/me/emergency-contact')
      .then(r => { if (!stop && r.contact?.email) setEmail(r.contact.email); }).catch(() => {});
    return () => { stop = true; clearTimeout(retry); };
  }, [tripId, status]);

  if (!info) return null;
  const showPin = !!info.pin && ['DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED'].includes(status);

  const share = async () => {
    if (!info.shareUrl) return;
    const data = { title: t('Follow my Zana trip'), text: t('Follow my Zana trip live:'), url: info.shareUrl };
    try {
      if (navigator.share) { await navigator.share(data); return; }
    } catch { return; }
    try { await navigator.clipboard.writeText(info.shareUrl); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch {}
  };

  const sendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true); setNote('');
    try {
      await api.post(`/rides/${tripId}/share`, { email });
      setNote(t('Sent. They can follow your trip until it ends.'));
      setEmailOpen(false);
    } catch (err: any) {
      setNote(String(err?.message).includes('TOO_MANY') ? t('You have shared this trip enough times.') : t('Could not send. Check the email address.'));
    } finally { setSending(false); }
  };

  return (
    <div className="mt-2 space-y-2">
      {showPin && (
        <div className="flex items-center gap-3 bg-zana-primary-light rounded-xl px-3 py-2.5">
          <KeyRound size={18} className="text-zana-primary shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-gray-900">{t('Your pickup PIN')}</p>
            <p className="text-[11px] text-zana-muted">{t('Tell it to your driver when you get in. The ride can only start with it.')}</p>
          </div>
          <p className="text-2xl font-black tracking-[0.25em] text-gray-900 tabular-nums" aria-label={t('Your pickup PIN')}>{info.pin}</p>
        </div>
      )}
      {info.shareUrl && (
        <div className="flex gap-2">
          <button onClick={share} className="flex-1 flex items-center justify-center gap-1.5 bg-gray-50 rounded-xl py-2.5 text-xs font-semibold text-gray-800">
            {copied ? <Check size={14} className="text-zana-primary" /> : <Share2 size={14} />}
            {copied ? t('Link copied') : t('Share trip')}
          </button>
          <button onClick={() => setEmailOpen(o => !o)} className="flex-1 flex items-center justify-center gap-1.5 bg-gray-50 rounded-xl py-2.5 text-xs font-semibold text-gray-800">
            <Mail size={14} /> {t('Email trip link')}
          </button>
        </div>
      )}
      {emailOpen && (
        <form onSubmit={sendEmail} className="flex gap-2">
          <input
            type="email" required value={email} onChange={e => setEmail(e.target.value)}
            placeholder={t('Their email address')}
            className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-zana-primary"
          />
          <button disabled={sending} className="bg-zana-primary text-white text-sm font-semibold rounded-xl px-4 disabled:opacity-50">{sending ? '…' : t('Send')}</button>
        </form>
      )}
      {note && <p className="text-[11px] text-zana-muted text-center">{note}</p>}
    </div>
  );
}
