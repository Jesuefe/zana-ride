'use client';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Headphones, Send } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';
import { markSupportSeen } from './supportSeen';

export type Audience = 'customer' | 'merchant' | 'driver';
type Message = { id: string; sender: 'customer' | 'staff' | 'system'; text: string; authorName?: string | null; createdAt: string };
type Chat = { aiTyping?: boolean; csatScore?: number | null; id: string; status: string; contactName?: string | null; assignedStaff?: { firstName?: string } | null; messages: Message[] };

const TOPICS: Record<Audience, string[]> = {
  customer: ['RIDE', 'DELIVERY', 'PAYMENT', 'REFUND', 'ACCOUNT', 'SAFETY', 'TECHNICAL', 'OTHER'],
  merchant: ['DELIVERY', 'MENU', 'PACKAGING', 'PAYOUT', 'ACCOUNT', 'TECHNICAL', 'OTHER'],
  driver: ['RIDE', 'DELIVERY', 'PAYOUT', 'DOCUMENTS', 'ACCOUNT', 'SAFETY', 'TECHNICAL', 'OTHER'],
};

const TEXT = {
  en: {
    evaJoined: 'Eva joined the chat', evaSub: 'AI assistant · Zana Support',
    title: 'Zana Support', sub: 'Our team replies here', back: 'Back', welcome: 'Welcome to Zana Support. How can we help you today?', change: 'Change',
    details: 'Tell us exactly what happened', reference: 'Order or trip number (optional)', contact: 'So we can call you back', name: 'Your name', phone: 'Phone number', email: 'Email address',
    start: 'Start chat', starting: 'Starting…', type: 'Type your message', send: 'Send', connecting: 'Connecting…', team: 'Zana team', you: 'Chatting with',
    assigned: (n: string) => `${n} from Zana has been assigned to you`, escalated: 'Your issue has been sent to our technical team', resolved: 'This conversation is resolved', again: 'Report another issue',
    required: 'Please fill in every field, with a valid phone number and email.', loadError: 'Could not reach support. Check your connection.', sendError: 'Your message was not sent. Try again.', retry: 'Try again',
    RIDE: 'Ride problem', DELIVERY: 'Delivery or order', PAYMENT: 'Payment or wallet', PAYOUT: 'Payout or earnings', REFUND: 'Refund', MENU: 'Menu or products', PACKAGING: 'Packaging', DOCUMENTS: 'Documents or approval', ACCOUNT: 'My account', SAFETY: 'Safety concern', TECHNICAL: 'App not working', OTHER: 'Something else',
  },
  fr: {
    evaJoined: 'Eva a rejoint la discussion', evaSub: 'Assistante IA · Assistance Zana',
    title: 'Assistance Zana', sub: 'Notre équipe répond ici', back: 'Retour', welcome: 'Bienvenue sur l’assistance Zana. Comment pouvons-nous vous aider ?', change: 'Modifier',
    details: 'Expliquez exactement ce qui s’est passé', reference: 'N° de commande ou de course (facultatif)', contact: 'Pour que nous puissions vous appeler', name: 'Votre nom', phone: 'Numéro de téléphone', email: 'Adresse e-mail',
    start: 'Démarrer', starting: 'Envoi…', type: 'Écrivez votre message', send: 'Envoyer', connecting: 'Connexion…', team: 'Équipe Zana', you: 'Vous discutez avec',
    assigned: (n: string) => `${n} de Zana s’occupe de votre demande`, escalated: 'Votre problème a été transmis à notre équipe technique', resolved: 'Cette conversation est résolue', again: 'Signaler un autre problème',
    required: 'Remplissez tous les champs avec un téléphone et un e-mail valides.', loadError: 'Assistance injoignable. Vérifiez votre connexion.', sendError: 'Message non envoyé. Réessayez.', retry: 'Réessayer',
    RIDE: 'Problème de course', DELIVERY: 'Livraison ou commande', PAYMENT: 'Paiement ou portefeuille', PAYOUT: 'Versement ou gains', REFUND: 'Remboursement', MENU: 'Menu ou produits', PACKAGING: 'Emballages', DOCUMENTS: 'Documents ou validation', ACCOUNT: 'Mon compte', SAFETY: 'Sécurité', TECHNICAL: 'L’application ne marche pas', OTHER: 'Autre chose',
  },
  rw: {
    evaJoined: 'Eva yinjiye mu kiganiro', evaSub: 'Umufasha wa AI · Ubufasha bwa Zana',
    title: 'Ubufasha bwa Zana', sub: 'Itsinda ryacu rirasubiriza hano', back: 'Subira inyuma', welcome: 'Murakaza neza ku bufasha bwa Zana. Twagufasha dute?', change: 'Hindura',
    details: 'Tubwire neza uko byagenze', reference: 'Nimero ya komande cyangwa urugendo (si ngombwa)', contact: 'Kugira ngo tuguhamagare', name: 'Izina ryawe', phone: 'Nimero ya telefoni', email: 'Imeyili',
    start: 'Tangira ikiganiro', starting: 'Turimo kohereza…', type: 'Andika ubutumwa bwawe', send: 'Ohereza', connecting: 'Turimo guhuza…', team: 'Itsinda rya Zana', you: 'Urimo kuvugana na',
    assigned: (n: string) => `${n} wo muri Zana ni we ugiye kugufasha`, escalated: 'Ikibazo cyawe cyoherejwe ku itsinda ry’ikoranabuhanga', resolved: 'Iki kiganiro cyararangiye', again: 'Menyesha ikindi kibazo',
    required: 'Uzuza imyanya yose, ushyiremo telefoni na imeyili nyabyo.', loadError: 'Ubufasha ntibuboneka. Reba interineti yawe.', sendError: 'Ubutumwa ntibwagiye. Ongera ugerageze.', retry: 'Ongera ugerageze',
    RIDE: 'Ikibazo cy’urugendo', DELIVERY: 'Kugemura cyangwa komande', PAYMENT: 'Kwishyura cyangwa wallet', PAYOUT: 'Amafaranga winjije', REFUND: 'Gusubizwa amafaranga', MENU: 'Menu cyangwa ibicuruzwa', PACKAGING: 'Ibipfunyikwamo', DOCUMENTS: 'Ibyangombwa', ACCOUNT: 'Konti yanjye', SAFETY: 'Umutekano', TECHNICAL: 'Porogaramu ntikora', OTHER: 'Ikindi',
  },
};

const field = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-base text-gray-900 outline-none focus:border-zana-primary';
const time = (d: string) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });


const RATE_TEXT = {
  en: { ask: 'How was our help?', placeholder: 'Anything we could do better? (optional)', send: 'Send rating', thanks: 'Thank you for your feedback!', fail: 'Could not send your rating. Try again.' },
  fr: { ask: 'Comment était notre aide ?', placeholder: 'Que pourrions-nous améliorer ? (facultatif)', send: 'Envoyer', thanks: 'Merci pour votre avis !', fail: 'Note non envoyée. Réessayez.' },
  rw: { ask: 'Ubufasha bwacu bwari bumeze bute?', placeholder: 'Hari icyo twakora neza kurushaho? (si ngombwa)', send: 'Ohereza', thanks: 'Urakoze ku bitekerezo byawe!', fail: 'Ntibyagiye. Ongera ugerageze.' },
};
function Rating({ chatId, current, lang }: { chatId: string; current?: number | null; lang: string }) {
  const t = RATE_TEXT[lang as keyof typeof RATE_TEXT] ?? RATE_TEXT.en;
  const [score, setScore] = useState(0); const [comment, setComment] = useState(''); const [done, setDone] = useState(Boolean(current)); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  if (done) return <p className="mt-3 text-center text-sm font-semibold text-gray-700">{t.thanks}</p>;
  const submit = async () => { setBusy(true); setErr(''); try { await api.post(`/support/chats/${chatId}/rating`, { score, comment }); setDone(true); } catch { setErr(t.fail); } setBusy(false); };
  return (
    <div className="mt-3 rounded-xl border border-gray-200 bg-white p-3 text-center">
      <p className="text-sm font-bold text-gray-800">{t.ask}</p>
      <div className="my-2 flex justify-center gap-1">{[1, 2, 3, 4, 5].map(n => <button key={n} type="button" aria-label={`${n}`} onClick={() => setScore(n)} className={`h-10 w-10 text-2xl leading-none ${n <= score ? 'text-amber-400' : 'text-gray-300'}`}>★</button>)}</div>
      {score > 0 && <><textarea value={comment} onChange={e => setComment(e.target.value)} maxLength={500} rows={2} placeholder={t.placeholder} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm outline-none focus:border-zana-primary" />
        {err && <p className="mt-1 text-xs text-red-600">{err}</p>}
        <button type="button" disabled={busy} onClick={submit} className="mt-2 w-full rounded-xl bg-zana-primary py-2.5 text-sm font-bold text-white disabled:opacity-50">{t.send}</button></>}
    </div>
  );
}

export default function SupportChat({ audience }: { audience: Audience }) {
  const router = useRouter();
  const { lang } = useLang();
  const s = TEXT[lang as keyof typeof TEXT] ?? TEXT.en;
  const [chat, setChat] = useState<Chat | null>(null);
  const [loading, setLoading] = useState(true);
  const [topic, setTopic] = useState('');
  const [form, setForm] = useState({ details: '', reference: '', name: '', phone: '', email: '' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const messages = chat?.messages ?? [];

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const chats = await api.get<Chat[]>('/support/chats');
      const current = chats.find(c => ['open', 'assigned'].includes(c.status) && c.contactName);
      if (current) setChat(current);
      else {
        const me = await api.get<any>('/users/me').catch(() => null);
        if (me) setForm(f => ({ ...f, name: [me.firstName, me.lastName].filter(Boolean).join(' '), phone: me.phone ?? '', email: me.email ?? '' }));
      }
    } catch { setError('loadError'); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const refresh = useCallback(async (id: string) => {
    try { setChat(await api.get<Chat>(`/support/chats/${id}`)); setError(e => (e === 'loadError' ? '' : e)); }
    catch { setError('loadError'); }
  }, []);
  useEffect(() => {
    if (!chat?.id) return;
    const t = setInterval(() => refresh(chat.id), chat.aiTyping ? 1200 : 3000);
    return () => clearInterval(t);
  }, [chat?.id, chat?.aiTyping, refresh]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); markSupportSeen(messages); }, [messages.length]);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    const ok = form.details.trim().length >= 5 && form.name.trim().length >= 2 && /^\+?[0-9 ()-]{7,20}$/.test(form.phone.trim()) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim());
    if (!ok) { setError('required'); return; }
    setBusy(true); setError('');
    try { setChat(await api.post<Chat>('/support/chats', { ...form, topic })); }
    catch { setError('sendError'); }
    setBusy(false);
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || !chat || busy) return;
    setBusy(true); setError('');
    try { await api.post(`/support/chats/${chat.id}/messages`, { text }); setDraft(''); await refresh(chat.id); }
    catch { setError('sendError'); }
    setBusy(false);
  };

  const again = () => { setChat(null); setTopic(''); setForm(f => ({ ...f, details: '', reference: '' })); };
  const agent = chat?.assignedStaff?.firstName;
  const evaHere = !agent && messages.some(m => m.authorName === 'Eva');
  const Eva = ({ size = 28 }: { size?: number }) => <img src="/eva.svg" alt="Eva" width={size} height={size} className="shrink-0 rounded-full" style={{ width: size, height: size }} />;
  const bubble = (text: string) => <div className="max-w-[85%] rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-3.5 py-2 text-sm text-gray-800">{text}</div>;
  const input = (key: keyof typeof form, label: string, type = 'text') => (
    <label className="block"><span className="mb-1 block text-xs font-semibold text-gray-600">{label}</span>
      <input type={type} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} className={field} /></label>
  );
  const problem = error && <div role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{s[error as 'loadError']}{error === 'loadError' && !chat && <button onClick={load} className="ml-2 font-bold underline">{s.retry}</button>}</div>;

  return (
    <div className="fixed inset-0 z-[65] mx-auto flex h-[100dvh] max-w-[480px] flex-col bg-gray-50">
      <header className="flex items-center gap-3 bg-zana-primary px-3 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <button onClick={() => router.back()} aria-label={s.back} className="rounded-full p-2"><ArrowLeft size={20} /></button>
        {evaHere ? <span className="relative"><Eva size={40} /><span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-zana-primary bg-green-400" /></span> : <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15"><Headphones size={20} /></span>}
        <div><h1 className="font-bold">{evaHere ? 'Eva' : s.title}</h1><p className="text-xs text-white/80">{agent ? `${s.you} ${agent}` : evaHere ? s.evaSub : s.sub}</p></div>
      </header>

      {!chat ? (
        <div className="flex-1 space-y-3 overflow-y-auto p-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          {loading ? <p className="py-8 text-center text-sm text-gray-500">{s.connecting}</p> : <>
            {bubble(s.welcome)}
            {!topic ? (
              <div className="flex flex-wrap justify-end gap-2 pt-4">
                {TOPICS[audience].map(t => <button key={t} onClick={() => { setTopic(t); setError(''); }} className="rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-800">{s[t as 'RIDE']}</button>)}
              </div>
            ) : (
              <form onSubmit={start} noValidate className="space-y-3">
                <div className="flex justify-end"><button type="button" onClick={() => setTopic('')} className="rounded-full bg-zana-primary px-4 py-2 text-sm font-semibold text-white">{s[topic as 'RIDE']} · <span className="underline">{s.change}</span></button></div>
                <label className="block"><span className="mb-1 block text-xs font-semibold text-gray-600">{s.details}</span>
                  <textarea rows={3} maxLength={3000} value={form.details} onChange={e => setForm({ ...form, details: e.target.value })} className={`${field} resize-none`} /></label>
                {input('reference', s.reference)}
                <p className="pt-1 text-sm font-bold text-gray-900">{s.contact}</p>
                {input('name', s.name)}
                {input('phone', s.phone, 'tel')}
                {input('email', s.email, 'email')}
                {problem}
                <button type="submit" disabled={busy} className="w-full rounded-xl bg-zana-primary py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? s.starting : s.start}</button>
              </form>
            )}
            {!topic && problem}
          </>}
        </div>
      ) : (
        <>
          <div className="flex-1 space-y-2 overflow-y-auto p-4">
            {messages.map(m => m.sender === 'system' ? (
              <p key={m.id} className="mx-auto w-fit max-w-[90%] rounded-full bg-gray-200/70 px-3 py-1 text-center text-xs text-gray-700">{m.text === 'EVA_JOINED' ? s.evaJoined : m.text === 'ASSIGNED' ? s.assigned(m.authorName || s.team) : s.escalated}</p>
            ) : (
              <div key={m.id} className={`flex items-end gap-2 ${m.sender === 'customer' ? 'justify-end' : 'justify-start'}`}>
                {m.sender === 'staff' && m.authorName === 'Eva' && <Eva />}
                <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 ${m.sender === 'customer' ? 'rounded-br-sm bg-zana-primary text-white' : 'rounded-bl-sm border border-gray-200 bg-white text-gray-800'}`}>
                  {m.sender === 'staff' && <p className="text-[11px] font-bold text-zana-primary">{m.authorName || s.team}</p>}
                  <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
                  <p className="mt-0.5 text-right text-[10px] opacity-60">{time(m.createdAt)}</p>
                </div>
              </div>
            ))}
            {chat.aiTyping && chat.status !== 'completed' && <div className="flex items-end gap-2"><Eva /><div className="flex gap-1 rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-3.5 py-3" aria-label="Eva is typing">{[0, 150, 300].map(d => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${d}ms` }} />)}</div></div>}
            {chat.status === 'completed' && <div className="pt-2 text-center text-sm text-gray-500">{s.resolved}<Rating chatId={chat.id} current={chat.csatScore} lang={lang} /><button onClick={again} className="mt-2 block w-full rounded-xl border border-zana-primary py-2.5 font-bold text-zana-primary">{s.again}</button></div>}
            {problem}
            <div ref={bottom} />
          </div>
          <form onSubmit={send} className="flex items-end gap-2 border-t border-gray-200 bg-white p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} maxLength={4000} placeholder={s.type} className="min-w-0 flex-1 resize-none rounded-2xl border border-gray-200 px-3 py-2.5 text-base text-gray-900 outline-none focus:border-zana-primary" />
            <button type="submit" disabled={!draft.trim() || busy} aria-label={s.send} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-zana-primary text-white disabled:opacity-40"><Send size={17} /></button>
          </form>
        </>
      )}
    </div>
  );
}
