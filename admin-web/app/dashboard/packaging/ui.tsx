'use client';
import { useState } from 'react';

export const money = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `RWF ${n.toLocaleString('en-US')}`);
export const card = 'rounded-2xl border border-slate-200 bg-white';
export const input = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
export const primary = 'rounded-xl bg-[#008F77] px-3 py-2 text-xs font-semibold text-white disabled:opacity-40';
export const secondary = 'rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40';

export type Access = { catalogue: boolean; price: boolean; stock: boolean; fulfil: boolean; type: boolean; refund: boolean };

export function accessFor(me: { role: string; accessRole?: string }): Access {
  const admin = me.role === 'ADMIN';
  const role = me.accessRole;
  return {
    catalogue: admin || role === 'INVENTORY_MANAGER',
    price: admin || role === 'FINANCE',
    refund: admin || role === 'FINANCE',
    stock: admin || role === 'INVENTORY_MANAGER',
    fulfil: admin || role === 'OPERATIONS',
    type: admin,
  };
}

export type Field = {
  name: string; label: string; type?: 'text' | 'number' | 'select' | 'checkbox';
  options?: [string, string][]; value?: string | number | boolean; optional?: boolean;
};

export function newOperationKey() {
  return crypto.randomUUID();
}

/**
 * An inline form. It keeps one operation key until the save succeeds, so
 * pressing Save again after a lost connection cannot move stock twice.
 */
export function ActionForm({ title, fields, submit, onDone, onCancel, note }: {
  title: string; fields: Field[]; note?: string;
  submit: (values: Record<string, any>, operationKey: string) => Promise<unknown>;
  onDone: () => void; onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, any>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === 'checkbox' ? false : f.type === 'select' ? f.options?.[0]?.[0] : '')])),
  );
  const [key] = useState(newOperationKey);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const incomplete = fields.some((f) => !f.optional && f.type !== 'checkbox' && String(values[f.name] ?? '').trim() === '');

  const save = async () => {
    setBusy(true); setError('');
    try {
      const cleaned: Record<string, any> = {};
      for (const f of fields) {
        const value = values[f.name];
        if (f.optional && String(value ?? '') === '') continue;
        cleaned[f.name] = f.type === 'number' ? Number(value) : value;
      }
      await submit(cleaned, key);
      onDone();
    } catch (e: any) {
      setError(String(e?.message ?? 'Could not save').replace(/_/g, ' ').toLowerCase());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#00A082]/40 bg-white p-4">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((f) => (
          <label key={f.name} className="text-xs font-semibold text-slate-600">
            {f.label}{f.optional ? ' (optional)' : ''}
            {f.type === 'select' ? (
              <select className={`${input} mt-1`} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                {f.options!.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            ) : f.type === 'checkbox' ? (
              <input type="checkbox" className="ml-2 align-middle" checked={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })} />
            ) : (
              <input className={`${input} mt-1`} type={f.type === 'number' ? 'number' : 'text'} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
            )}
          </label>
        ))}
      </div>
      {error && <p className="mt-3 text-xs font-semibold text-rose-700">{error}</p>}
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy || incomplete} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
        <button className={secondary} disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: React.ReactNode[]; empty: string }) {
  return (
    <section className={`${card} overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>{head.map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr>
          </thead>
          <tbody>
            {children.length ? children : <tr><td colSpan={head.length} className="px-4 py-10 text-center text-slate-400">{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
