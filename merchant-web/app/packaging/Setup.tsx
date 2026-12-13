'use client';
import { useState } from 'react';
import { api } from '../../lib/api/client';
import { Problem, card, count, input, primary, secondary, useSave } from './form';

export type Item = { id: string; name: string; size: string | null; unit: string; price: number | null; active: boolean };
export type Rule = { scopeKey: string; packagingId: string; quantity: number; mandatory: boolean; usable: boolean };
export type Overview = {
  businessType: 'RESTAURANT' | 'RETAIL' | null;
  charging: boolean;
  items: Item[];
  rules: Rule[];
  setup: { configured: boolean; hasDefault: boolean; uncoveredProducts: { id: string; name: string }[] };
};

// The packaging used for one scope: the whole order, or one product.
export function RuleEditor({ items, rules, path, onSaved }: {
  items: Item[]; rules: Rule[]; path: string; onSaved: () => unknown;
}) {
  const usable = items.filter((item) => item.active && item.price !== null);
  const [chosen, setChosen] = useState<Record<string, { quantity: string; mandatory: boolean }>>(() =>
    Object.fromEntries(rules.filter((r) => r.usable).map((r) => [r.packagingId, { quantity: String(r.quantity), mandatory: r.mandatory }])),
  );
  const { busy, error, run } = useSave();
  const [saved, setSaved] = useState(false);
  const change = (next: typeof chosen) => { setSaved(false); setChosen(next); };

  if (!usable.length) return <p className="mt-2 text-sm text-gray-500">No packaging items are available yet.</p>;

  const lines = Object.entries(chosen).map(([packagingId, line]) => ({ packagingId, quantity: count(line.quantity), mandatory: line.mandatory }));

  return (
    <div className="mt-3 space-y-2">
      {usable.map((item) => {
        const line = chosen[item.id];
        return (
          <div key={item.id} className="rounded-xl border border-gray-100 p-3">
            <label className="flex items-center gap-3">
              <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={!!line}
                onChange={() => {
                  const next = { ...chosen };
                  if (line) delete next[item.id];
                  else next[item.id] = { quantity: '1', mandatory: true };
                  change(next);
                }} />
              <span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">
                {item.name}{item.size ? ` (${item.size})` : ''}
              </span>
              <span className="text-xs text-gray-500">{item.price!.toLocaleString()} RWF</span>
            </label>
            {line && (
              <div className="mt-2 flex items-center gap-4 pl-7 text-xs text-gray-600">
                <label>Quantity
                  <input inputMode="numeric" className={`${input} ml-2 !w-16`} value={line.quantity}
                    onChange={(e) => change({ ...chosen, [item.id]: { ...line, quantity: e.target.value.replace(/\D/g, '') } })} />
                </label>
                <label className="flex items-center gap-1">
                  <input type="checkbox" className="accent-emerald-600" checked={line.mandatory}
                    onChange={(e) => change({ ...chosen, [item.id]: { ...line, mandatory: e.target.checked } })} />
                  Required
                </label>
              </div>
            )}
          </div>
        );
      })}
      <Problem text={error} />
      <button className={primary} disabled={busy || lines.some((l) => l.quantity < 1)}
        onClick={() => run(() => api.put(path, { items: lines }), async () => { setSaved(true); await onSaved(); })}>
        {busy ? 'Saving…' : saved ? 'Saved' : 'Save'}
      </button>
    </div>
  );
}

// Retail stores keep their own list of packaging and prices.
export function OwnItems({ items, onSaved }: { items: Item[]; onSaved: () => unknown }) {
  const empty = { id: '', name: '', size: '', price: '', active: true };
  const [form, setForm] = useState<typeof empty | null>(null);
  const { busy, error, run } = useSave();
  const save = () => {
    const body = { name: form!.name, size: form!.size, price: count(form!.price), active: form!.active };
    return run(
      () => (form!.id ? api.patch(`/merchant/packaging/items/${form!.id}`, body) : api.post('/merchant/packaging/items', body)),
      async () => { setForm(null); await onSaved(); },
    );
  };
  return (
    <section className={card}>
      <h2 className="text-sm font-bold text-gray-900">My packaging items</h2>
      <p className="mt-1 text-xs text-gray-500">You supply these and set the price.</p>
      <div className="mt-3 space-y-2">
        {items.map((item) => (
          <div key={item.id} className="flex items-center gap-3 rounded-xl border border-gray-100 p-3">
            <span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">
              {item.name}{item.size ? ` (${item.size})` : ''}{!item.active && <span className="ml-2 text-xs text-gray-400">off</span>}
            </span>
            <span className="text-xs text-gray-500">{(item.price ?? 0).toLocaleString()} RWF</span>
            <button className={secondary} onClick={() => setForm({ id: item.id, name: item.name, size: item.size ?? '', price: String(item.price ?? ''), active: item.active })}>Edit</button>
          </div>
        ))}
      </div>
      {form ? (
        <div className="mt-3 space-y-2">
          <input className={input} placeholder="Name, for example Gift bag" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className={input} placeholder="Size (optional)" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
          <input className={input} placeholder="Price in RWF" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value.replace(/\D/g, '') })} />
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" className="accent-emerald-600" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> In use
          </label>
          <Problem text={error} />
          <div className="flex gap-2">
            <button className={primary} disabled={busy || !form.name.trim() || form.price === ''} onClick={save}>{busy ? 'Saving…' : 'Save item'}</button>
            <button className={secondary} onClick={() => setForm(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button className={`${secondary} mt-3`} onClick={() => setForm(empty)}>Add item</button>
      )}
    </section>
  );
}
