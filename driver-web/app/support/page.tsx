'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Headphones, Send } from 'lucide-react';
import { api } from '../../lib/api/client';
import { useLang } from '../../lib/LangContext';
import { markSupportSeen } from '../../components/SupportLink';

type Message = { id: string; sender: 'customer' | 'staff'; text: string; createdAt: string };

const TEXT = {
  en: { title: 'Zana Support', sub: 'Our team replies here', hello: 'How can we help you?', hint: 'Write your message below. The reply appears on this screen.', type: 'Type your message', send: 'Send', back: 'Back', connecting: 'Connecting…', loadError: 'Could not reach support. Check your connection.', sendError: 'Your message was not sent. Try again.', retry: 'Try again' },
  fr: { title: 'Assistance Zana', sub: 'Notre équipe répond ici', hello: 'Comment pouvons-nous vous aider ?', hint: 'Écrivez votre message ci-dessous. La réponse apparaît sur cet écran.', type: 'Écrivez votre message', send: 'Envoyer', back: 'Retour', connecting: 'Connexion…', loadError: 'Assistance injoignable. Vérifiez votre connexion.', sendError: 'Message non envoyé. Réessayez.', retry: 'Réessayer' },
  rw: { title: 'Ubufasha bwa Zana', sub: 'Itsinda ryacu rirasubiriza hano', hello: 'Twagufasha dute?', hint: 'Andika ubutumwa bwawe hasi. Igisubizo kizagaragara hano.', type: 'Andika ubutumwa bwawe', send: 'Ohereza', back: 'Subira inyuma', connecting: 'Turimo guhuza…', loadError: 'Ubufasha ntibuboneka. Reba interineti yawe.', sendError: 'Ubutumwa ntibwagiye. Ongera ugerageze.', retry: 'Ongera ugerageze' },
};

export default function SupportPage() {
  const router = useRouter();
  const { lang } = useLang();
  const s = TEXT[lang] ?? TEXT.en;
  const [chatId, setChatId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<'' | 'loadError' | 'sendError'>('');
  const bottom = useRef<HTMLDivElement>(null);

  // Opens the current conversation, or starts one.
  const connect = useCallback(async () => {
    try { const chat = await api.post<{ id: string; messages: Message[] }>('/support/chats', {}); setChatId(chat.id); setMessages(chat.messages ?? []); setError(''); }
    catch { setError('loadError'); }
  }, []);
  useEffect(() => { connect(); }, [connect]);

  const refresh = useCallback(async (id: string) => {
    try { setMessages(await api.get<Message[]>(`/support/chats/${id}/messages`)); setError(e => (e === 'loadError' ? '' : e)); }
    catch { setError('loadError'); }
  }, []);
  useEffect(() => {
    if (!chatId) return;
    refresh(chatId);
    const t = setInterval(() => refresh(chatId), 3000);
    return () => clearInterval(t);
  }, [chatId, refresh]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); markSupportSeen(messages); }, [messages.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !chatId || sending) return;
    setSending(true); setError('');
    try { await api.post(`/support/chats/${chatId}/messages`, { text }); setDraft(''); await refresh(chatId); }
    catch { setError('sendError'); }
    setSending(false);
  };

  return (
    <div className="fixed inset-0 z-[65] mx-auto flex h-[100dvh] max-w-[480px] flex-col bg-gray-50">
      <header className="flex items-center gap-3 bg-zana-primary px-3 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <button onClick={() => router.back()} aria-label={s.back} className="rounded-full p-2"><ArrowLeft size={20} /></button>
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15"><Headphones size={20} /></span>
        <div><h1 className="font-bold">{s.title}</h1><p className="text-xs text-white/80">{s.sub}</p></div>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-4">
        {!chatId && !error && <p className="py-8 text-center text-sm text-gray-500">{s.connecting}</p>}
        {chatId && messages.length === 0 && <div className="mx-auto mt-10 max-w-xs text-center"><p className="font-bold text-gray-900">{s.hello}</p><p className="mt-1 text-sm text-gray-500">{s.hint}</p></div>}
        {messages.map(m => (
          <div key={m.id} className={`flex ${m.sender === 'customer' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${m.sender === 'customer' ? 'rounded-br-sm bg-zana-primary text-white' : 'rounded-bl-sm border border-gray-200 bg-white text-gray-800'}`}>
              <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
              <p className="mt-0.5 text-right text-[10px] opacity-60">{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
          </div>
        ))}
        {error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{s[error]}{!chatId && <button onClick={connect} className="ml-2 font-bold underline">{s.retry}</button>}</div>}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="flex items-end gap-2 border-t border-gray-200 bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
        <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} maxLength={4000} placeholder={s.type} className="min-w-0 flex-1 resize-none rounded-2xl border border-gray-200 px-3 py-2.5 text-base text-gray-900 outline-none focus:border-zana-primary" />
        <button type="submit" disabled={!draft.trim() || sending || !chatId} aria-label={s.send} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zana-primary text-white disabled:opacity-40"><Send size={17} /></button>
      </form>
    </div>
  );
}
