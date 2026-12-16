'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MessageCircle, Headphones } from 'lucide-react';
import { useLang } from '../../../lib/LangContext';
import { api } from '../../../lib/api/client';
import HelpFaq from '../../../components/HelpFaq';
import { lastReply, readSeen } from '../../../components/supportSeen';

// Help & Support: live chat and WhatsApp only. There are no support tickets.
export default function HelpPage() {
  const { t } = useLang();
  const router = useRouter();
  const [chatUnread, setChatUnread] = useState(false);
  const [chatActive, setChatActive] = useState(false);

  useEffect(() => {
    api.get<{ status: string; contactName?: string | null; messages?: { sender: string; createdAt: string }[] }[]>('/support/chats')
      .then(chats => {
        const current = chats.find(c => ['open', 'assigned'].includes(c.status) && c.contactName);
        setChatActive(Boolean(current));
        const at = lastReply(current?.messages ?? []);
        setChatUnread(Boolean(at && at > readSeen()));
      })
      .catch(() => { /* signed out or offline: the chat button still works */ });
  }, []);

  // The WhatsApp number is never in the app. The server gives us the link when this is tapped.
  const [openingWhatsapp, setOpeningWhatsapp] = useState(false);
  const [whatsappError, setWhatsappError] = useState('');
  const openWhatsapp = async () => {
    setOpeningWhatsapp(true); setWhatsappError('');
    try {
      const { url } = await api.get<{ url: string }>('/support/whatsapp/link');
      window.open(`${url}?text=${encodeURIComponent(t('Hello Zana, I need help with'))}`, '_blank', 'noopener,noreferrer');
    } catch { setWhatsappError(t('Could not open WhatsApp. Please use live chat instead.')); }
    setOpeningWhatsapp(false);
  };

  return (
    <div className="p-4 pb-24">
      <div className="flex items-center gap-3 mb-6">
        <button onClick={() => router.back()} aria-label={t('Go back')} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center"><ArrowLeft size={16} /></button>
        <h1 className="text-lg font-bold text-gray-900">{t('Help & Support')}</h1>
      </div>

      <section className="mb-4 rounded-2xl bg-zana-primary p-5 text-white shadow-sm">
        <div className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.12em] text-white/80"><Headphones size={14} /> {t('Live support')}</div>
        <h2 className="text-xl font-extrabold leading-tight">{t('Chat with the Zana team')}</h2>
        <p className="mt-1 text-sm text-white/90">{t('Talk to a real person about rides, orders, payments or your account. Replies appear right here in the app.')}</p>
        <button type="button" onClick={() => router.push('/support')} className="relative mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3.5 text-sm font-bold text-zana-primary">
          <MessageCircle size={17} /> {chatActive ? t('Continue your chat') : t('Start a chat')}
          {chatUnread && <span aria-label={t('New reply')} className="absolute right-3 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-red-500" />}
        </button>
        <p className="mt-3 text-xs text-white/80">{t('For immediate danger, contact local emergency services first.')}</p>
      </section>

      <section className="mb-6 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
        <h2 className="text-base font-bold text-gray-900">{t('Message us on WhatsApp')}</h2>
        <p className="mt-1 text-sm text-gray-500">{t('Prefer WhatsApp? Send us a message any time. You get instant answers to common questions, and our team picks up the rest.')}</p>
        <button type="button" onClick={openWhatsapp} disabled={openingWhatsapp} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-3.5 text-sm font-bold text-white disabled:opacity-60">
          <MessageCircle size={17} /> {t('Open WhatsApp')}
        </button>
        {whatsappError && <p className="mt-2 text-center text-xs text-red-600">{whatsappError}</p>}
      </section>

      <section className="mb-5">
        <h2 className="mb-3 text-base font-bold text-gray-900">{t('Frequently asked questions')}</h2>
        <HelpFaq />
      </section>

      <p className="mt-5 text-center text-xs text-gray-500">
        <a href="https://zanaride.rw/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">{t('Terms of Service')}</a>
        {' · '}
        <a href="https://zanaride.rw/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-zana-primary underline">{t('Privacy Policy')}</a>
      </p>
    </div>
  );
}
