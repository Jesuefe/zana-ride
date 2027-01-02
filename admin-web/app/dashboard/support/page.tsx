'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCheck, Info, MessageCircle, Phone, Search, Send, StickyNote, UserPlus, Volume2, VolumeX, X } from 'lucide-react';
import { api } from '../../../lib/api/client';
import RetentionCard from '../../../components/support/RetentionCard';
import RequestsPanel from '../../../components/support/RequestsPanel';
import CrmPanel, { Me, TeamMember, levelChip, slaChip } from '../../../components/support/CrmPanel';
import { CustomersView, ReportsView, TeamView } from '../../../components/support/Views';

type Person = { id: string; firstName?: string; lastName?: string; phone: string; language?: string; role?: string; merchant?: { businessName: string } | null };
type Chat = { sla?: { frtState: string; resolveState: string }; escalationLevel?: number; tags?: string[]; contactName?: string | null; contactPhone?: string | null; contactEmail?: string | null; topic?: string | null; escalatedAt?: string | null; escalatedByName?: string | null; escalationNote?: string | null; id: string; status: string; priority: string; category: string; createdAt: string; lastCustomerMessageAt?: string | null; user: Person; assignedStaff?: { firstName?: string } | null; lastMessage?: { sender: string; text: string; authorName?: string | null; createdAt: string } | null; unread: boolean };
type Message = { id: string; sender: string; text: string; authorName?: string | null; createdAt: string };
const systemText = (m: { text: string; authorName?: string | null }) => (m.text === 'EVA_JOINED' ? 'Eva (AI) joined the chat' : m.text === 'ASSIGNED' ? `${m.authorName || 'Staff'} was assigned` : `${m.authorName || 'Staff'} escalated this to tech`);

const WHO: Record<string, { label: string; chip: string; avatar: string }> = {
  CUSTOMER: { label: 'Customer', chip: 'bg-sky-50 text-sky-700', avatar: 'bg-sky-100 text-sky-800' },
  MERCHANT: { label: 'Merchant', chip: 'bg-amber-50 text-amber-800', avatar: 'bg-amber-100 text-amber-900' },
  DRIVER: { label: 'Driver', chip: 'bg-violet-50 text-violet-700', avatar: 'bg-violet-100 text-violet-800' },
};
const who = (u?: Person) => WHO[u?.role ?? 'CUSTOMER'] ?? WHO.CUSTOMER;
const nameOf = (u?: Person) => u?.merchant?.businessName || [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.phone || 'Unknown';
const money = (n?: number) => `${Number(n || 0).toLocaleString()} RWF`;
const clock = (d: string) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const day = (d: string) => { const x = new Date(d); return x.toDateString() === new Date().toDateString() ? 'Today' : x.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const short = (d: string) => (day(d) === 'Today' ? clock(d) : day(d));
const nice = (s?: string) => String(s ?? '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
const QUICK = ['Thanks for contacting Zana. I am checking this for you.', 'Please share the order or transaction reference.', 'This is fixed now. Please try again.'];

export default function SupportPage() {
  const [tab, setTab] = useState<'open' | 'mine' | 'escalated' | 'tech' | 'completed'>('open');
  const [view, setView] = useState<'inbox' | 'customers' | 'reports' | 'team'>('inbox');
  const [me, setMe] = useState<Me | null>(null);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [macros, setMacros] = useState<{ id: string; title: string; body: string }[]>([]);
  const reloadTeam = useCallback(() => { api.get<TeamMember[]>('/admin/support/crm/team').then(setTeam).catch(() => {}); }, []);
  useEffect(() => { api.get<Me>('/admin/support/crm/me').then(setMe).catch(() => {}); reloadTeam(); api.get<any[]>('/admin/support/crm/macros').then(setMacros).catch(() => {}); }, [reloadTeam]);
  const [audience, setAudience] = useState('ALL');
  const [search, setSearch] = useState('');
  const [chats, setChats] = useState<Chat[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [selected, setSelected] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [details, setDetails] = useState(false);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState(false);
  const [evaText, setEvaText] = useState('');
  const [evaStatus, setEvaStatus] = useState<'RESOLVED' | 'IN_PROGRESS' | 'NEED_INFO'>('IN_PROGRESS');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [sound, setSound] = useState(true);
  const selectedId = useRef('');
  const waiting = useRef<Set<string> | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const soundOn = useRef(sound);
  soundOn.current = sound;

  const beep = () => { try { const c = new AudioContext(), o = c.createOscillator(), g = c.createGain(); o.connect(g); g.connect(c.destination); o.frequency.value = 760; g.gain.value = 0.04; o.start(); o.stop(c.currentTime + 0.13); } catch { /* sound is optional */ } };

  const loadChats = useCallback(async () => {
    try {
      const rows = await api.get<Chat[]>(`/admin/support/chats?tab=${tab}&search=${encodeURIComponent(search)}`);
      // Beep once for each new message waiting for an answer.
      const now = new Set(rows.filter(c => c.unread).map(c => `${c.id}:${c.lastMessage?.createdAt}`));
      if (soundOn.current && waiting.current && [...now].some(k => !waiting.current!.has(k))) beep();
      waiting.current = now;
      setChats(rows); setLoaded(true); setError('');
      setSelected(s => (s ? rows.find(c => c.id === s.id) ?? s : s));
    } catch (e: any) { setError(e?.message || 'Could not load conversations'); }
  }, [tab, search]);

  const loadMessages = useCallback(async (id: string) => {
    try {
      const rows = await api.get<Message[]>(`/admin/support/chats/${id}/messages`);
      if (selectedId.current !== id) return;
      setMessages(rows);
      await api.patch(`/admin/support/chats/${id}/read`, {});
    } catch (e: any) { setError(e?.message || 'Could not load the conversation'); }
  }, []);

  const open = (c: Chat) => {
    selectedId.current = c.id; setSelected(c); setMessages([]); setSummary(null); setDraft(''); setNote(false);
    loadMessages(c.id);
    api.get<any>(`/admin/customers/${c.user.id}/summary`).then(s => { if (selectedId.current === c.id) setSummary(s); }).catch(() => {});
  };
  const close = () => { selectedId.current = ''; setSelected(null); setDetails(false); };

  useEffect(() => { loadChats(); const t = setInterval(loadChats, 4000); return () => clearInterval(t); }, [loadChats]);
  useEffect(() => { const t = setInterval(() => { if (selectedId.current) loadMessages(selectedId.current); }, 3000); return () => clearInterval(t); }, [loadMessages]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await loadChats(); setError(''); } catch (e: any) { setError(e?.message || 'That did not work'); }
    setBusy(false);
  };
  const send = () => {
    const text = draft.trim();
    if (!selected || !text || busy) return;
    run(async () => { await api.post(`/admin/support/chats/${selected.id}/messages`, { text, sender: note ? 'note' : 'staff' }); setDraft(''); setNote(false); await loadMessages(selected.id); });
  };
  const sendEva = () => {
    const text = evaText.trim();
    if (!selected || !text || busy) return;
    run(async () => { await api.post(`/admin/support/chats/${selected.id}/eva-reply`, { text, status: evaStatus }); setEvaText(''); setNotice('Sent to Eva. She will tell the customer.'); await loadMessages(selected.id); });
  };
  const escalate = () => {
    if (!selected) return;
    const reason = window.prompt('What is the technical problem? The tech team will see this.')?.trim();
    if (!reason) return;
    run(async () => { await api.patch(`/admin/support/chats/${selected.id}/escalate`, { note: reason }); await loadMessages(selected.id); });
  };
  const resolve = () => selected && run(async () => { await api.patch(`/admin/support/chats/${selected.id}/complete`); close(); });

  const shown = chats.filter(c => audience === 'ALL' || (c.user.role ?? 'CUSTOMER') === audience)
    .sort((a, b) => Number(b.unread) - Number(a.unread) || +new Date(b.lastMessage?.createdAt ?? b.createdAt) - +new Date(a.lastMessage?.createdAt ?? a.createdAt));
  const done = selected?.status === 'completed';
  const select = 'rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700';

  const Row = ({ label, value }: { label: string; value: React.ReactNode }) => <div className="flex justify-between gap-3 py-1 text-xs"><span className="text-slate-500">{label}</span><span className="text-right font-semibold text-slate-800">{value}</span></div>;
  const History = ({ title, rows }: { title: string; rows: any[] }) => (
    <div className="border-t border-slate-100 p-4">
      <h4 className="mb-1 text-xs font-bold text-slate-900">{title}</h4>
      {rows.length === 0 && <p className="text-xs text-slate-400">Nothing yet.</p>}
      {rows.map((r, i) => <Row key={r.id ?? i} label={`${short(r.createdAt ?? r.requestedAt)} · ${nice(r.status)}`} value={money(r.total ?? r.finalFare ?? r.estimatedFare ?? r.fare ?? r.amount)} />)}
    </div>
  );

  const nav = (
    <div className="mb-3 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1">
      {([['inbox', 'Inbox'], ['customers', 'Customers'], ['reports', 'Reports'], ['team', 'Team & rules']] as const).map(([k, l]) => <button key={k} onClick={() => setView(k)} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${view === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>)}
    </div>
  );
  if (view !== 'inbox') return <>{nav}{view === 'customers' ? <CustomersView /> : view === 'reports' ? <ReportsView /> : <TeamView me={me} team={team} reloadTeam={reloadTeam} />}</>;

  return (
    <>
      {nav}
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Messages from customers, merchants and drivers.</p>
        <button onClick={() => setSound(s => !s)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">{sound ? <Volume2 size={14} /> : <VolumeX size={14} />} Sound {sound ? 'on' : 'off'}</button>
      </div>
      {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      {notice && <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-sm text-emerald-800">{notice} <button onClick={() => setNotice('')} className="ml-2 font-bold underline">OK</button></p>}
      <div className="flex h-[calc(100dvh-170px)] min-h-[460px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <section className={`${selected ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-slate-200 lg:w-[320px] lg:border-r`}>
          <div className="space-y-2 border-b border-slate-200 p-3">
            <div className="flex rounded-lg bg-slate-100 p-1">
              {([['open', 'Open'], ['mine', 'Mine'], ['escalated', 'Escalated'], ['tech', 'Tech'], ['completed', 'Resolved']] as const).map(([k, l]) => <button key={k} onClick={() => { waiting.current = null; setTab(k); close(); }} className={`flex-1 rounded-md py-1.5 text-xs font-bold ${tab === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>{l}</button>)}
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 focus-within:border-[#00A082]"><Search size={14} className="text-slate-400" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, shop or phone" className="w-full bg-transparent text-sm outline-none" /></label>
            <div className="flex flex-wrap gap-1">
              {[['ALL', 'Everyone'], ['CUSTOMER', 'Customers'], ['MERCHANT', 'Merchants'], ['DRIVER', 'Drivers']].map(([k, l]) => <button key={k} onClick={() => setAudience(k)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${audience === k ? 'bg-[#00A082] text-white' : 'bg-slate-100 text-slate-600'}`}>{l}</button>)}
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {shown.map(c => (
              <button key={c.id} onClick={() => open(c)} className={`flex w-full gap-3 border-b border-slate-100 p-3 text-left ${selected?.id === c.id ? 'bg-[#E3F5F1]' : 'hover:bg-slate-50'}`}>
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-black ${who(c.user).avatar}`}>{nameOf(c.user)[0]?.toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2"><b className="truncate text-sm text-slate-900">{nameOf(c.user)}</b><span className="shrink-0 text-[10px] text-slate-400">{short(c.lastMessage?.createdAt ?? c.createdAt)}</span></span>
                  <span className={`mt-0.5 block truncate text-xs ${c.unread ? 'font-bold text-slate-900' : 'text-slate-500'}`}>{!c.lastMessage ? '' : c.lastMessage.sender === 'system' ? systemText(c.lastMessage) : `${c.lastMessage.sender === 'staff' ? `${c.lastMessage.authorName || 'Staff'}: ` : c.lastMessage.sender === 'note' ? 'Note: ' : ''}${c.lastMessage.text}`}</span>
                  <span className="mt-1.5 flex items-center gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${who(c.user).chip}`}>{who(c.user).label}</span>
                    {levelChip(c.escalationLevel)}{slaChip(c.sla?.frtState === 'BREACHED' || c.sla?.resolveState === 'BREACHED' ? 'BREACHED' : c.sla?.frtState === 'DUE_SOON' || c.sla?.resolveState === 'DUE_SOON' ? 'DUE_SOON' : undefined)}
                    {c.escalatedAt && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-bold text-orange-800">Tech</span>}
                    {c.topic && <span className="truncate text-[10px] text-slate-500">{c.topic}</span>}
                    {c.unread && <span className="shrink-0 whitespace-nowrap rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">Needs reply</span>}
                    {['HIGH', 'URGENT'].includes(c.priority) && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">{nice(c.priority)}</span>}
                  </span>
                </span>
              </button>
            ))}
            {loaded && shown.length === 0 && <p className="p-8 text-center text-sm text-slate-400">{search ? 'No conversation matches.' : tab === 'completed' ? 'Nothing resolved yet.' : 'No one is waiting. New messages appear here.'}</p>}
          </div>
        </section>

        <section className={`${selected ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col`}>
          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center text-slate-400"><MessageCircle size={36} /><p className="mt-3 text-sm font-bold text-slate-600">Choose a conversation</p><p className="mt-1 text-xs">Unanswered messages are at the top of the list.</p></div>
          ) : (
            <>
              <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3">
                <button onClick={close} aria-label="Back to list" className="rounded-lg p-1.5 text-slate-500 lg:hidden"><ArrowLeft size={18} /></button>
                <div className="min-w-0 flex-1 basis-[calc(100%-3rem)] sm:basis-0"><h2 className="truncate text-sm font-black text-slate-900">{nameOf(selected.user)}</h2>{selected.topic && <p className="truncate text-xs font-semibold text-slate-700">{selected.topic}{selected.escalatedAt ? ' · Escalated to tech' : ''}</p>}<p className="text-xs text-slate-500">{who(selected.user).label} · {selected.contactPhone || selected.user.phone}{selected.assignedStaff ? ` · Assigned to ${selected.assignedStaff.firstName || 'staff'}` : ' · Not assigned'}</p></div>
                <a href={`tel:${selected.contactPhone || selected.user.phone}`} aria-label="Call" className="rounded-lg border border-slate-200 p-2 text-slate-600"><Phone size={15} /></a>
                {!done && <button disabled={busy} onClick={() => run(() => api.patch(`/admin/support/chats/${selected.id}/assign`))} className="flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"><UserPlus size={14} /> Take it</button>}
                {selected.user?.role === 'CUSTOMER' && <button disabled={busy} onClick={() => { if (window.confirm('File an account deletion request for this customer? Operations will arrange any payout and close the account.')) run(async () => { await api.post('/admin/deletion-requests', { userId: selected.user.id, chatId: selected.id, reason: 'Customer asked support to delete the account' }); setNotice('Deletion request sent to Operations.'); }); }} className="rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700">Delete account request</button>}
                {!done && !selected.escalatedAt && <button disabled={busy} onClick={escalate} className="rounded-lg border border-orange-300 px-3 py-2 text-xs font-bold text-orange-700">Tech issue</button>}
                {!done && <button disabled={busy} onClick={resolve} className="flex items-center gap-1 rounded-lg bg-[#00A082] px-3 py-2 text-xs font-bold text-white"><CheckCheck size={14} /> Resolve</button>}
                <button onClick={() => setDetails(v => !v)} aria-label="Show details" className="rounded-lg border border-slate-200 p-2 text-slate-600 2xl:hidden"><Info size={15} /></button>
              </header>
              <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 p-4">
                {messages.map((m, i) => (
                  <div key={m.id}>
                    {(i === 0 || day(messages[i - 1].createdAt) !== day(m.createdAt)) && <p className="my-2 text-center text-[10px] font-bold uppercase text-slate-400">{day(m.createdAt)}</p>}
                    {m.sender === 'system' ? <p className="mx-auto w-fit rounded-full bg-slate-200/70 px-3 py-1 text-center text-xs text-slate-600">{systemText(m)} · {clock(m.createdAt)}</p> : <div className={`flex ${m.sender === 'customer' ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 ${m.sender === 'note' ? 'border border-amber-200 bg-amber-50 text-amber-900' : m.sender === 'customer' ? 'rounded-bl-sm border border-slate-200 bg-white text-slate-800' : 'rounded-br-sm bg-[#00A082] text-white'}`}>
                        {m.sender === 'note' && <p className="text-[10px] font-bold uppercase">Staff-only note{m.authorName ? ` · ${m.authorName}` : ''}</p>}
                        {m.sender === 'staff' && <p className="text-[11px] font-bold opacity-80">{m.authorName || 'Staff'}</p>}
                        <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
                        <p className="mt-0.5 text-right text-[10px] opacity-60">{clock(m.createdAt)}</p>
                      </div>
                    </div>}
                  </div>
                ))}
                <div ref={bottom} />
              </div>
              {!done && selected.tags?.some(t => t === 'AI escalated' || t.startsWith('Eva action:')) && (
                <div className="border-t border-violet-200 bg-violet-50 p-3">
                  <p className="mb-2 text-xs font-bold text-violet-900">Eva needs your team on this chat. Tell Eva what is going on and she will update the customer.</p>
                  <div className="mb-2 flex flex-wrap gap-1.5">{([['RESOLVED', 'Resolved'], ['IN_PROGRESS', 'Working on it'], ['NEED_INFO', 'Need info from customer']] as const).map(([k, label]) => <button key={k} type="button" onClick={() => setEvaStatus(k)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${evaStatus === k ? 'border-violet-600 bg-violet-600 text-white' : 'border-violet-200 bg-white text-violet-800'}`}>{label}</button>)}</div>
                  <div className="flex items-end gap-2"><textarea value={evaText} onChange={e => setEvaText(e.target.value)} rows={2} maxLength={1500} placeholder="What is the situation? e.g. The ride was charged correctly, 2,697 RWF plus fee." className="min-w-0 flex-1 resize-none rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500" /><button onClick={sendEva} disabled={busy || !evaText.trim()} className="rounded-lg bg-violet-600 px-4 py-3 text-sm font-bold text-white disabled:opacity-40">Reply to Eva</button></div>
                </div>
              )}
              <div className={`border-t border-slate-200 p-3 ${note ? 'bg-amber-50' : ''}`}>
                <div className="mb-2 flex gap-1.5 overflow-x-auto">{(macros.length ? macros.map(x => ({ k: x.id, label: x.title, text: x.body })) : QUICK.map(q => ({ k: q, label: q, text: q }))).map(q => <button key={q.k} title={q.text} onClick={() => setDraft(q.text)} className="shrink-0 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600">{q.label}</button>)}</div>
                <div className="flex items-end gap-2">
                  <button onClick={() => setNote(n => !n)} title="Staff-only note" className={`rounded-lg border p-2.5 ${note ? 'border-amber-400 bg-amber-100' : 'border-slate-200 bg-white text-slate-500'}`}><StickyNote size={17} /></button>
                  <textarea value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} rows={2} maxLength={4000} placeholder={note ? 'Note for staff only' : done ? 'Reply to reopen this conversation' : 'Write a reply'} className="min-w-0 flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#00A082]" />
                  <button onClick={send} disabled={busy || !draft.trim()} aria-label="Send" className={`rounded-lg p-3 text-white disabled:opacity-40 ${note ? 'bg-amber-600' : 'bg-[#00A082]'}`}><Send size={17} /></button>
                </div>
              </div>
            </>
          )}
        </section>

        {selected && (
          <aside className={`${details ? 'fixed inset-y-0 right-0 z-50 w-[300px] shadow-2xl' : 'hidden'} overflow-y-auto border-l border-slate-200 bg-white 2xl:static 2xl:z-auto 2xl:block 2xl:w-[290px] 2xl:shrink-0 2xl:shadow-none`}>
            <div className="p-4">
              <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-black text-slate-900">Details</h3>{details && <button onClick={() => setDetails(false)} aria-label="Close details" className="2xl:hidden"><X size={16} /></button>}</div>
              <div className="mb-3 flex gap-2">
                <select aria-label="Priority" disabled={busy || done} value={selected.priority} onChange={e => run(() => api.patch(`/admin/support/chats/${selected.id}/metadata`, { priority: e.target.value }))} className={`${select} flex-1`}>{['LOW', 'NORMAL', 'HIGH', 'URGENT'].map(v => <option key={v} value={v}>{nice(v)} priority</option>)}</select>
                <select aria-label="Topic" disabled={busy || done} value={selected.category} onChange={e => run(() => api.patch(`/admin/support/chats/${selected.id}/metadata`, { category: e.target.value }))} className={`${select} flex-1`}>{['GENERAL', 'PAYMENT', 'RIDE', 'DELIVERY', 'DRIVER', 'MERCHANT', 'ACCOUNT', 'SAFETY', 'REFUND', 'TECHNICAL'].map(v => <option key={v} value={v}>{nice(v)}</option>)}</select>
              </div>
              {selected.contactName && <div className="mb-3 rounded-xl bg-[#E3F5F1] p-3">
                <p className="text-xs font-bold text-slate-900">To call back</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{selected.contactName}</p>
                <a href={`tel:${selected.contactPhone}`} className="block text-sm text-[#00806A]">{selected.contactPhone}</a>
                <a href={`mailto:${selected.contactEmail}`} className="block break-all text-sm text-[#00806A]">{selected.contactEmail}</a>
              </div>}
              {selected.escalatedAt && <div className="mb-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-900"><b>Escalated by {selected.escalatedByName}</b>{selected.escalationNote && <p className="mt-1">{selected.escalationNote}</p>}</div>}
              {!summary ? <p className="text-xs text-slate-400">Loading account…</p> : (
                <>
                  <Row label="Name" value={[summary.firstName, summary.lastName].filter(Boolean).join(' ') || '—'} />
                  <Row label="Phone" value={summary.phone} />
                  <Row label="Language" value={String(summary.language || 'en').toUpperCase()} />
                  <Row label="Wallet" value={money(summary.walletBalance)} />
                  {summary.role === 'MERCHANT' && summary.merchant && <>
                    <Row label="Shop" value={summary.merchant.businessName} />
                    <Row label="Account" value={nice(summary.merchant.status)} />
                    <Row label="Store switch" value={summary.merchant.isOpen ? 'Open' : 'Closed'} />
                    <Link href={`/dashboard/merchants/view?id=${summary.merchant.id}`} className="mt-2 block rounded-lg bg-slate-100 py-2 text-center text-xs font-bold text-slate-700">Open merchant page</Link>
                  </>}
                  {summary.role === 'DRIVER' && summary.driver && <>
                    <Row label="Vehicle" value={`${summary.driver.vehicle} · ${summary.driver.plate}`} />
                    <Row label="Approval" value={nice(summary.driver.approvalStatus)} />
                    <Row label="Rating" value={Number(summary.driver.rating).toFixed(1)} />
                  </>}
                </>
              )}
            </div>
            <CrmPanel chatId={selected.id} done={done} me={me} team={team} refreshKey={`${selected.escalationLevel ?? 0}:${selected.status}`} onChanged={loadChats} />
            <RequestsPanel chatId={selected.id} done={done} />
            {selected.user?.role === 'CUSTOMER' && <RetentionCard chatId={selected.id} userId={selected.user.id} role={me?.role} />}
            {summary && <>
              {summary.role === 'MERCHANT' ? <History title="Latest orders" rows={summary.merchant?.orders ?? []} />
                : summary.role === 'DRIVER' ? <History title="Latest trips" rows={summary.driver?.trips ?? []} />
                : <History title="Latest rides" rows={summary.rides ?? []} />}
              <History title="Latest wallet transactions" rows={summary.topups ?? []} />
              {summary.complaints?.length > 0 && <div className="border-t border-slate-100 p-4"><h4 className="mb-1 text-xs font-bold text-slate-900">Complaints</h4>{summary.complaints.map((c: any, i: number) => <p key={i} className="py-1 text-xs"><b>{c.reason}</b> <span className="text-slate-500">{c.details}</span></p>)}</div>}
            </>}
          </aside>
        )}
      </div>
    </>
  );
}
