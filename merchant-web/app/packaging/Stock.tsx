'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api/client';
import { Problem, card, count, explain, input, primary, secondary, useSave } from './form';

type Row = {
  id: string; name: string; unit: string; active: boolean; preset: boolean; low: boolean;
  onHand: number; onTheWay: number; targetLevel: number; canRequest: number;
};
type Line = { packagingId: string; requested: number; approved: number | null; dispatched: number; received: number; packaging: { name: string } };
type Request = { id: string; status: string; createdAt: string; decisionNote: string | null; items: Line[] };

// One screen for the three things entered per item: a request, a count, or a delivery.
function Quantities({ title, hint, lines, button, needsReason, submit, onDone, onCancel }: {
  title: string; hint?: string; button: string;
  lines: { id: string; label: string; value: string }[];
  needsReason?: (values: Record<string, number>) => boolean;
  submit: (values: Record<string, number>, reason: string, operationKey: string) => Promise<unknown>;
  onDone: () => unknown; onCancel: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(lines.map((l) => [l.id, l.value])));
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave();
  // Blank lines are left out rather than sent as zero.
  const entered = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== '').map(([id, v]) => [id, count(v)]));
  const askReason = needsReason?.(entered) ?? false;
  return (
    <section className={`${card} border-zana-primary`}>
      <h2 className="text-sm font-bold text-gray-900">{title}</h2>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
      <div className="mt-3 space-y-2">
        {lines.map((line) => (
          <label key={line.id} className="flex items-center justify-between gap-3 text-sm text-gray-800">
            <span>{line.label}</span>
            <input inputMode="numeric" className={`${input} !w-24`} value={values[line.id]}
              onChange={(e) => setValues({ ...values, [line.id]: e.target.value.replace(/\D/g, '') })} />
          </label>
        ))}
        {askReason && (
          <input className={input} placeholder="Why do you need more than your target?" value={reason} onChange={(e) => setReason(e.target.value)} />
        )}
      </div>
      <Problem text={error} />
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy || !Object.keys(entered).length || (askReason && !reason.trim())}
          onClick={() => run((key) => submit(entered, reason.trim(), key), onDone)}>
          {busy ? 'Sending…' : button}
        </button>
        <button className={secondary} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

function Damage({ rows, onDone, onCancel }: { rows: Row[]; onDone: () => unknown; onCancel: () => void }) {
  const [packagingId, setPackagingId] = useState(rows[0].id);
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, run } = useSave();
  return (
    <section className={`${card} border-zana-primary`}>
      <h2 className="text-sm font-bold text-gray-900">Report damaged packaging</h2>
      <div className="mt-3 space-y-2">
        <select className={input} value={packagingId} onChange={(e) => setPackagingId(e.target.value)}>
          {rows.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
        <input className={input} inputMode="numeric" placeholder="How many" value={quantity} onChange={(e) => setQuantity(e.target.value.replace(/\D/g, ''))} />
        <input className={input} placeholder="What happened" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <Problem text={error} />
      <div className="mt-3 flex gap-2">
        <button className={primary} disabled={busy || count(quantity) < 1 || !reason.trim()}
          onClick={() => run((operationKey) => api.post('/merchant/packaging/damaged', { packagingId, quantity: count(quantity), reason, operationKey }), onDone)}>
          {busy ? 'Sending…' : 'Report'}
        </button>
        <button className={secondary} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}

export default function Stock() {
  const [data, setData] = useState<{ rows: Row[]; requests: Request[] } | null>(null);
  const [open, setOpen] = useState<'request' | 'count' | 'damage' | { delivery: Request } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const [rows, requests] = await Promise.all([
        api.get<Row[]>('/merchant/packaging/stock'),
        api.get<Request[]>('/merchant/packaging/requests'),
      ]);
      setData({ rows, requests });
    } catch (e) {
      setError(explain(e));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data) return error ? <Problem text={error} /> : <p className="text-sm text-gray-400">Loading…</p>;

  const { rows, requests } = data;
  const requestable = rows.filter((row) => row.preset && row.active);
  const held = rows.filter((row) => row.onHand > 0);
  const done = async () => { setOpen(null); await load(); };
  const close = () => setOpen(null);
  const cancel = async (id: string) => {
    setError('');
    try {
      await api.post(`/merchant/packaging/requests/${id}/cancel`);
      await load();
    } catch (e) {
      setError(explain(e));
    }
  };

  if (!rows.length) {
    return <p className={`${card} text-sm text-gray-500`}>Choose your packaging under Setup first. You can then request it from Zana.</p>;
  }

  return (
    <div className="space-y-4">
      <Problem text={error} />
      {open === 'request' && (
        <Quantities title="Request packaging from Zana" hint="Filled in up to your target." button="Send request"
          lines={requestable.map((row) => ({ id: row.id, label: row.name, value: row.canRequest ? String(row.canRequest) : '' }))}
          needsReason={(values) => requestable.some((row) => (values[row.id] ?? 0) > row.canRequest)}
          submit={(values, overCapReason) => api.post('/merchant/packaging/requests', {
            items: Object.entries(values).filter(([, q]) => q > 0).map(([packagingId, quantity]) => ({ packagingId, quantity })),
            ...(overCapReason ? { overCapReason } : {}),
          })}
          onDone={done} onCancel={close} />
      )}
      {open === 'count' && (
        <Quantities title="Count your stock" hint="Enter what is on the shelf. Leave blank what you did not count." button="Save count"
          lines={rows.filter((row) => row.onHand > 0 || row.targetLevel > 0).map((row) => ({ id: row.id, label: `${row.name} (recorded ${row.onHand})`, value: '' }))}
          submit={(values, _reason, operationKey) => api.post('/merchant/packaging/counts', {
            items: Object.entries(values).map(([packagingId, counted]) => ({ packagingId, counted })), operationKey,
          })}
          onDone={done} onCancel={close} />
      )}
      {open === 'damage' && <Damage rows={held} onDone={done} onCancel={close} />}
      {open && typeof open === 'object' && (
        <Quantities title="Confirm delivery" hint="Change a number if fewer arrived." button="Confirm received"
          lines={open.delivery.items.filter((i) => i.dispatched > i.received)
            .map((i) => ({ id: i.packagingId, label: i.packaging.name, value: String(i.dispatched - i.received) }))}
          submit={(values, _reason, operationKey) => api.post(`/merchant/packaging/requests/${open.delivery.id}/receive`, {
            items: Object.entries(values).map(([packagingId, quantity]) => ({ packagingId, quantity })), operationKey,
          })}
          onDone={done} onCancel={close} />
      )}

      <section className={card}>
        <h2 className="text-sm font-bold text-gray-900">My stock</h2>
        <div className="mt-2 divide-y divide-gray-100">
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-semibold text-gray-900">{row.name}</p>
                <p className="text-xs text-gray-500">
                  {row.targetLevel ? `Target ${row.targetLevel}` : 'Target not set by Zana yet'}{row.onTheWay ? ` · ${row.onTheWay} on the way` : ''}
                </p>
              </div>
              <p className={`text-lg font-black ${row.low ? 'text-red-600' : 'text-gray-900'}`}>{row.onHand}{row.low && <span className="ml-1 text-xs">low</span>}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className={primary} disabled={!requestable.length} onClick={() => setOpen('request')}>Request more</button>
          <button className={secondary} disabled={!rows.some((r) => r.onHand > 0 || r.targetLevel > 0)} onClick={() => setOpen('count')}>Count stock</button>
          <button className={secondary} disabled={!held.length} onClick={() => setOpen('damage')}>Report damage</button>
        </div>
      </section>

      <section className={card}>
        <h2 className="text-sm font-bold text-gray-900">My requests</h2>
        {!requests.length && <p className="mt-2 text-sm text-gray-500">No requests yet.</p>}
        <div className="mt-2 space-y-2">
          {requests.map((request) => (
            <div key={request.id} className="rounded-xl border border-gray-100 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500">{new Date(request.createdAt).toLocaleDateString()}</span>
                <span className="text-xs font-bold text-gray-700">{request.status.replace(/_/g, ' ').toLowerCase()}</span>
              </div>
              {request.items.map((item) => (
                <p key={item.packagingId} className="text-sm text-gray-800">
                  {item.packaging.name}: asked {item.requested}
                  {item.approved !== null && `, approved ${item.approved}`}
                  {item.dispatched > 0 && `, received ${item.received} of ${item.dispatched}`}
                </p>
              ))}
              {request.decisionNote && <p className="mt-1 text-xs text-gray-500">{request.decisionNote}</p>}
              {['DISPATCHED', 'PARTIALLY_DELIVERED'].includes(request.status) && (
                <button className={`${primary} mt-2`} onClick={() => setOpen({ delivery: request })}>Confirm delivery</button>
              )}
              {['DRAFT', 'SUBMITTED'].includes(request.status) && (
                <button className={`${secondary} mt-2`} onClick={() => cancel(request.id)}>Cancel request</button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
