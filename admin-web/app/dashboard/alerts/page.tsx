'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { api } from '../../../lib/api/client';

type Alert = { id: string; type: string; title: string; body: string | null; readAt: string | null; createdAt: string };
const KIND: Record<string, string> = { EVA_ALERT: 'System watch', EVA_ESCALATION: 'Escalation', AI_ESCALATION: 'Escalation', EVA_ACTION_REQUEST: 'Eva needs you' };
const ago = (d: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

// Everything Eva and the system flag for the team, in one place, so nothing goes unmissed.
export default function AlertsPage() {
  const [items, setItems] = useState<Alert[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setItems(await api.get<Alert[]>('/admin/alerts')); setError(''); } catch (e: any) { setError(e?.message ?? 'Could not load alerts.'); }
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  const unread = items.filter(i => !i.readAt).length;
  const markRead = async () => { try { await api.post('/admin/alerts/read', {}); await load(); } catch { /* shown on next load */ } };
  return (
    <div className="mx-auto max-w-3xl p-4">
      <div className="mb-4 flex items-center gap-3">
        <Bell size={22} className="text-[#00A082]" />
        <div className="flex-1"><h1 className="text-xl font-black text-slate-900">Alerts</h1><p className="text-xs text-slate-500">What Eva and the system need the team to act on. Phones get these as notifications too.</p></div>
        <button onClick={load} aria-label="Refresh" className="rounded-lg border border-slate-200 p-2 text-slate-500"><RefreshCw size={16} /></button>
        {unread > 0 && <button onClick={markRead} className="flex items-center gap-1.5 rounded-lg bg-[#00A082] px-3 py-2 text-xs font-bold text-white"><CheckCheck size={14} />Mark all read</button>}
      </div>
      {error && <p className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loaded && !items.length && !error && <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No alerts. Eva is watching the system.</p>}
      <ul className="space-y-2">
        {items.map(a => {
          const urgent = a.title.startsWith('URGENT');
          return (
            <li key={a.id} className={`rounded-xl border p-3 ${urgent ? 'border-red-300 bg-red-50' : a.readAt ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50'}`}>
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide text-slate-500"><span>{KIND[a.type] ?? 'Alert'}</span><span>·</span><span>{ago(a.createdAt)}</span></div>
              <p className="mt-0.5 text-sm font-bold text-slate-900">{a.title}</p>
              {a.body && <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-700">{a.body}</p>}
              {(a.type === 'EVA_ACTION_REQUEST' || a.type.includes('ESCALATION')) && <Link href="/dashboard/support" className="mt-2 inline-block text-xs font-bold text-[#00A082] underline">Open Support and reply to Eva</Link>}
              {a.type === 'EVA_ALERT' && a.title.includes('SOS') && <Link href="/dashboard/safety" className="mt-2 inline-block text-xs font-bold text-red-700 underline">Open Safety now</Link>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
