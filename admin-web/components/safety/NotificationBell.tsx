'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { api } from '../../lib/api/client';
import { Notice, kigali } from './types';

export default function NotificationBell({ refreshKey, onOpenLink }: { refreshKey: number; onOpenLink: (link: string) => void }) {
  const [items, setItems] = useState<Notice[]>([]); const [unread, setUnread] = useState(0); const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => api.get<{ items: Notice[]; unread: number }>('/safety/notifications').then(r => { setItems(r.items); setUnread(r.unread); }).catch(() => {}), []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  useEffect(() => { const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  const readAll = async () => { const r = await api.post<{ items: Notice[]; unread: number }>('/safety/notifications/read', {}); setItems(r.items); setUnread(r.unread); };
  const tone = (c: string) => (c === 'CRITICAL' || c === 'SOS' ? 'bg-red-500' : c === 'ESCALATION' ? 'bg-orange-500' : 'bg-slate-400');
  return <div ref={box} className="relative">
    <button onClick={() => setOpen(o => !o)} aria-label="Notifications" className="relative rounded-lg border border-slate-300 bg-white p-2"><Bell size={14} />{unread > 0 && <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold text-white">{unread > 9 ? '9+' : unread}</span>}</button>
    {open && <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl"><div className="flex items-center justify-between border-b border-slate-100 px-3 py-2"><p className="text-sm font-black">Notifications</p>{unread > 0 && <button onClick={readAll} className="text-xs font-semibold text-[#00806A]">Mark all read</button>}</div>
      <div className="max-h-96 overflow-y-auto">{items.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">Nothing yet.</p> : items.map(n => <button key={n.id} onClick={() => { setOpen(false); if (n.link) onOpenLink(n.link); void api.post('/safety/notifications/read', { ids: [n.id] }).then(load); }} className={`flex w-full gap-2 border-b border-slate-50 px-3 py-2.5 text-left hover:bg-slate-50 ${n.readAt ? 'opacity-60' : ''}`}><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${tone(n.category)}`} /><span><span className="block text-sm font-bold text-slate-900">{n.title}</span>{n.body && <span className="block text-xs text-slate-600">{n.body}</span>}<span className="block text-[10px] text-slate-400">{n.category} · {kigali(n.createdAt)}</span></span></button>)}</div></div>}
  </div>;
}
