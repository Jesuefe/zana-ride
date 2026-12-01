'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../lib/api/client';

type Cash = { outstanding: number; limit: number; restricted: boolean; manual?: boolean; reason?: string | null };

/** Explains why cash jobs are closed and how to reopen them. Shows a soft warning when close to the limit. */
export default function CashLimitBanner() {
  const router = useRouter();
  const [c, setC] = useState<Cash | null>(null);
  useEffect(() => {
    const load = () => api.get<Cash>('/driver-market/cash-status').then(setC).catch(() => {});
    load(); const t = setInterval(load, 60000); return () => clearInterval(t);
  }, []);
  if (!c) return null;
  const near = !c.restricted && c.limit > 0 && c.outstanding >= c.limit * 0.7;
  if (!c.restricted && !near) return null;
  return (
    <div className={`rounded-2xl px-4 py-3 border ${c.restricted ? 'bg-red-50 border-red-100' : 'bg-amber-50 border-amber-100'}`}>
      <p className={`text-sm font-bold ${c.restricted ? 'text-red-700' : 'text-amber-700'}`}>
        {c.restricted ? 'Cash jobs are paused' : 'You are close to your cash limit'}
      </p>
      <p className="text-xs text-gray-600 mt-0.5">
        {c.manual
          ? `Zana has paused cash jobs on your account${c.reason ? `: ${c.reason}` : ''}. You can still take card and mobile-money jobs.`
          : `You owe Zana ${c.outstanding.toLocaleString()} RWF from cash jobs (limit ${c.limit.toLocaleString()} RWF). ${c.restricted ? 'Pay it to open cash jobs again — card and mobile-money jobs stay open.' : 'Pay it soon to keep cash jobs open.'}`}
      </p>
      <button onClick={() => router.push('/earnings')} className="mt-2 text-xs font-bold text-zana-primary underline">Pay what you owe</button>
    </div>
  );
}
