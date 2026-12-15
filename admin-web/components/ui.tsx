'use client';

import { ReactNode } from 'react';
import { Inbox, Search } from 'lucide-react';

/** Page title block: small section label, big title, one-line description, and actions on the right. */
export function PageHeader({ eyebrow, title, desc, actions }: { eyebrow?: string; title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.16em] text-[#00806A]"><span className="h-1.5 w-1.5 rounded-full bg-[#00A082]" />{eyebrow}</p>}
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">{title}</h1>
        {desc && <p className="mt-1 max-w-2xl text-sm text-slate-500">{desc}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export type Tab = { key: string; label: string; count?: number; tone?: 'amber' | 'green' | 'red' | 'slate' };
const TONE: Record<string, string> = { amber: 'bg-amber-100 text-amber-800', green: 'bg-emerald-100 text-emerald-800', red: 'bg-rose-100 text-rose-800', slate: 'bg-slate-200 text-slate-700' };

/** Segmented status tabs with live counts: staff see what is pending at a glance and open it with one tap. */
export function StatusTabs({ tabs, value, onChange }: { tabs: Tab[]; value: string; onChange: (k: string) => void }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5">
      {tabs.map(t => {
        const on = t.key === value;
        return (
          <button key={t.key} role="tab" aria-selected={on} onClick={() => onChange(t.key)}
            className={'flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition ' + (on ? 'bg-[#00A082] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100')}>
            {t.label}
            {typeof t.count === 'number' && <span className={'min-w-[1.4rem] rounded-full px-1.5 py-0.5 text-center text-[11px] font-bold ' + (on ? 'bg-white/25 text-white' : TONE[t.tone || 'slate'])}>{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

const BADGE: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-800 ring-amber-200', NEW: 'bg-sky-100 text-sky-800 ring-sky-200',
  APPROVED: 'bg-emerald-100 text-emerald-800 ring-emerald-200', ACTIVE: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  ONLINE: 'bg-emerald-100 text-emerald-800 ring-emerald-200', DELIVERED: 'bg-emerald-100 text-emerald-800 ring-emerald-200', COMPLETED: 'bg-emerald-100 text-emerald-800 ring-emerald-200',
  REJECTED: 'bg-rose-100 text-rose-800 ring-rose-200', CANCELLED: 'bg-rose-100 text-rose-800 ring-rose-200', FAILED: 'bg-rose-100 text-rose-800 ring-rose-200',
  SUSPENDED: 'bg-slate-200 text-slate-700 ring-slate-300', OFFLINE: 'bg-slate-100 text-slate-600 ring-slate-200', DISABLED: 'bg-slate-200 text-slate-700 ring-slate-300',
};
export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  const s = String(status || '').toUpperCase();
  const text = label || s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase()) || '—';
  return <span className={'inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ' + (BADGE[s] || 'bg-blue-50 text-blue-800 ring-blue-200')}>{text}</span>;
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="relative block w-full sm:max-w-xs">
      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder || 'Search…'} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-[#00A082]" />
    </label>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400"><Inbox size={22} /></div>
      <p className="text-sm font-bold text-slate-700">{title}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Avatar({ name }: { name: string }) {
  const t = (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase()).join('') || '?';
  return <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E3F5F1] text-xs font-extrabold text-[#00806A]">{t}</span>;
}

/** Table card wrapper: consistent border, scrolling on small screens. */
export function TableCard({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white"><div className="overflow-x-auto">{children}</div></div>;
}
