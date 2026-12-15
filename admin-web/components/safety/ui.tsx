'use client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
export const Box = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => <div className={`rounded-xl border border-slate-200 bg-white ${className}`}>{children}</div>;
export const Empty = ({ text }: { text: string }) => <Box className="p-10 text-center text-sm text-slate-500">{text}</Box>;
export const Label = ({ children }: { children: React.ReactNode }) => <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{children}</p>;
export const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#00806A]';
export const btn = (tone: 'dark' | 'green' | 'red' | 'ghost' = 'dark') => `rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-40 ${tone === 'dark' ? 'bg-[#0B1F3A] text-white' : tone === 'green' ? 'bg-emerald-600 text-white' : tone === 'red' ? 'bg-red-600 text-white' : 'border border-slate-300 bg-white text-slate-700'}`;
export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  return <div className="mt-3 flex items-center justify-between text-xs text-slate-600"><span>{total} record{total === 1 ? '' : 's'}</span><div className="flex items-center gap-2"><button disabled={page <= 1} onClick={() => onPage(page - 1)} className="rounded-lg border border-slate-300 bg-white p-1.5 disabled:opacity-40"><ChevronLeft size={14} /></button><span>Page {page} of {pages}</span><button disabled={page >= pages} onClick={() => onPage(page + 1)} className="rounded-lg border border-slate-300 bg-white p-1.5 disabled:opacity-40"><ChevronRight size={14} /></button></div></div>;
}
export function Tabs<T extends string>({ items, value, onChange }: { items: [T, string][]; value: T; onChange: (v: T) => void }) {
  return <div className="flex flex-wrap gap-2">{items.map(([k, l]) => <button key={k} onClick={() => onChange(k)} className={`rounded-lg px-3 py-1.5 text-xs font-bold ${value === k ? 'bg-[#0B1F3A] text-white' : 'border border-slate-300 bg-white text-slate-600'}`}>{l}</button>)}</div>;
}
export const errMsg = (e: any, fallback: string) => (typeof e?.message === 'string' && e.message.length > 0 && e.message.length < 200 ? e.message : fallback);
