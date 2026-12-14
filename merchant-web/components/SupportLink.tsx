'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Headphones } from 'lucide-react';
import { api } from '../lib/api/client';
import { useLang } from '../lib/LangContext';

const KEY = 'zana_support_seen';
type Message = { sender: string; createdAt: string };
const lastReply = (messages: Message[]) => messages.filter(m => m.sender === 'staff').map(m => m.createdAt).sort().pop() ?? '';

export function markSupportSeen(messages: Message[]) {
  const at = lastReply(messages);
  if (at) try { localStorage.setItem(KEY, at); } catch { /* the dot just stays */ }
}

const TEXT = {
  en: { title: 'Chat with Zana Support', sub: 'Ask us anything about your account', reply: 'New reply from Zana' },
  fr: { title: 'Discuter avec Zana', sub: 'Une question sur votre compte ?', reply: 'Nouvelle réponse de Zana' },
  rw: { title: 'Vugana na Zana', sub: 'Tubaze icyo ari cyo cyose kuri konti yawe', reply: 'Igisubizo gishya cya Zana' },
};

/** Entry to live chat, with a marker when support has replied. */
export default function SupportLink({ className = '' }: { className?: string }) {
  const { lang } = useLang();
  const s = TEXT[lang] ?? TEXT.en;
  const [unread, setUnread] = useState(false);
  useEffect(() => {
    const check = () => api.get<{ messages: Message[] }[]>('/support/chats').then(chats => {
      let seen = '';
      try { seen = localStorage.getItem(KEY) ?? ''; } catch { /* treat as unseen */ }
      setUnread(lastReply(chats.flatMap(c => c.messages)) > seen);
    }).catch(() => {});
    check();
    const t = setInterval(check, 20000);
    return () => clearInterval(t);
  }, []);
  return (
    <Link href="/support" className={`flex items-center gap-3 rounded-2xl bg-white px-4 py-3.5 shadow-sm ${className}`}>
      <span className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zana-primary-light text-zana-primary"><Headphones size={20} />{unread && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-red-500 ring-2 ring-white" />}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-gray-900">{s.title}</span><span className={`block text-xs ${unread ? 'font-bold text-red-600' : 'text-gray-500'}`}>{unread ? s.reply : s.sub}</span></span>
      <ChevronRight size={16} className="text-gray-400" />
    </Link>
  );
}
