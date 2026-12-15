'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ChevronRight, ClipboardCheck, ShieldAlert, Store, Wallet, Users } from 'lucide-react';
import { getActionCentre, ActionCentreData } from '../lib/api/admin';

const ICONS: Record<string, any> = { urgent: ShieldAlert, people: Users, commerce: Store, money: Wallet };

/** One place that lists everything waiting on a person, so nobody has to open each page to find pending work. */
export default function ActionCentre() {
  const [d, setD] = useState<ActionCentreData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    const load = () => getActionCentre().then(v => { if (!off) { setD(v); setFailed(false); } }).catch(() => { if (!off) setFailed(true); });
    load();
    const t = setInterval(load, 15000);
    return () => { off = true; clearInterval(t); };
  }, []);

  if (failed && !d) return null;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Action centre">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className={'flex h-10 w-10 items-center justify-center rounded-xl ' + (d && d.total > 0 ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>
            {d && d.total === 0 ? <CheckCircle2 size={19} /> : <ClipboardCheck size={19} />}
          </div>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-slate-900">Action centre</h2>
            <p className="text-xs text-slate-500">{!d ? 'Loading…' : d.total === 0 ? 'Nothing is waiting. All clear.' : `${d.total} item${d.total === 1 ? '' : 's'} waiting on your team`}</p>
          </div>
        </div>
      </div>
      <div className="grid gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-4">
        {(d?.groups || []).map(g => {
          const Icon = ICONS[g.key] || ClipboardCheck;
          const sum = g.items.reduce((n, i) => n + i.count, 0);
          const items = [...g.items].sort((a, b) => b.count - a.count);
          return (
            <div key={g.key} className="bg-white p-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600"><Icon size={14} /> {g.title}</p>
                {sum > 0 && <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">{sum}</span>}
              </div>
              <ul className="space-y-1">
                {items.map(i => (
                  <li key={i.key}>
                    <Link href={i.href} className={'group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm transition ' + (i.count > 0 ? 'bg-slate-50 font-semibold text-slate-800 hover:bg-[#E3F5F1]' : 'text-slate-400 hover:bg-slate-50')}>
                      <span className="min-w-0 truncate">{i.label}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {i.count > 0
                          ? <span className={'min-w-[1.6rem] rounded-full px-2 py-0.5 text-center text-xs font-extrabold ' + (i.urgent ? 'bg-red-500 text-white' : 'bg-amber-100 text-amber-800')}>{i.count}</span>
                          : <CheckCircle2 size={14} className="text-emerald-500" />}
                        <ChevronRight size={14} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-[#00A082]" />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
