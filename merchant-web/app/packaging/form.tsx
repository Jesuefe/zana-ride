'use client';
import { useState } from 'react';

export const card = 'rounded-2xl border border-gray-100 bg-white p-4 shadow-sm';
export const input = 'w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900';
export const primary = 'rounded-xl bg-zana-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-40';
export const secondary = 'rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold text-gray-700 disabled:opacity-40';

export const explain = (e: any) => String(e?.message ?? 'Something went wrong').replace(/_/g, ' ').toLowerCase();
export const count = (value: string) => Number(value.replace(/\D/g, '') || 0);

/**
 * Runs one save at a time. The operation key stays the same until a save
 * succeeds, so tapping again after a lost connection cannot move stock twice.
 */
export function useSave() {
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (save: (operationKey: string) => Promise<unknown>, done: () => unknown) => {
    setBusy(true);
    setError('');
    try {
      await save(key);
      setKey(crypto.randomUUID());
      await done();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function Problem({ text }: { text: string }) {
  return text ? <p className="mt-2 text-xs font-bold text-red-600">{text}</p> : null;
}
