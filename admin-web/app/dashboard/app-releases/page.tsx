'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';

type Release = {
  id: string; app: string; versionName: string; versionCode: number; sizeBytes: number;
  notes: string | null; mandatory: boolean; active: boolean; publishedAt: string;
};
const NAMES: Record<string, string> = { driver: 'Zana Driver', merchant: 'Zana Merchant', customer: 'Zana', admin: 'Zana Admin' };

export default function AppReleasesPage() {
  const [rows, setRows] = useState<Release[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState<{ id: string; notes: string } | null>(null);

  const load = useCallback(() => {
    api.get<Release[]>('/downloads/admin/releases').then(setRows).catch(e => setError(e?.message || 'Could not load releases'));
  }, []);
  useEffect(load, [load]);

  const patch = async (id: string, body: Partial<Pick<Release, 'mandatory' | 'active' | 'notes'>>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(id); setError('');
    try { await api.patch(`/downloads/admin/releases/${id}`, body); await load(); }
    catch (e: any) { setError(e?.message || 'Could not save'); }
    setBusy('');
  };

  const newest = new Map<string, number>();
  rows?.forEach(r => { if (r.active && (newest.get(r.app) ?? 0) < r.versionCode) newest.set(r.app, r.versionCode); });

  return (
    <div className="p-6 max-w-5xl">
      <h1 className="text-2xl font-black text-gray-900">App releases</h1>
      <p className="mt-1 text-sm text-gray-500">
        Builds published to the Zana app store (zanaride.rw/apps). The newest active build of each app is what people download
        and what drivers are prompted to install. New builds are published by the GitHub build workflow.
      </p>
      {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!rows && !error && <p className="mt-6 text-sm text-gray-500">Loading…</p>}
      {rows && rows.length === 0 && <p className="mt-6 text-sm text-gray-500">No builds published yet.</p>}

      <div className="mt-5 space-y-3">
        {rows?.map(r => {
          const live = r.active && newest.get(r.app) === r.versionCode;
          return (
            <div key={r.id} className="rounded-2xl border border-gray-200 bg-white p-4">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold text-gray-900">{NAMES[r.app] ?? r.app} {r.versionName}</p>
                <span className="text-xs text-gray-400">code {r.versionCode} · {(r.sizeBytes / 1048576).toFixed(1)} MB · {new Date(r.publishedAt).toLocaleString()}</span>
                {live && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">Current</span>}
                {!r.active && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-500">Hidden</span>}
                {r.mandatory && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">Mandatory</span>}
              </div>

              {editing?.id === r.id ? (
                <div className="mt-2">
                  <textarea value={editing.notes} onChange={e => setEditing({ id: r.id, notes: e.target.value })}
                    rows={3} className="w-full rounded-xl border border-gray-300 p-2 text-sm" />
                  <div className="mt-2 flex gap-2">
                    <button disabled={busy === r.id} onClick={async () => { await patch(r.id, { notes: editing.notes }); setEditing(null); }}
                      className="rounded-xl bg-gray-900 px-3 py-1.5 text-xs font-bold text-white">Save notes</button>
                    <button onClick={() => setEditing(null)} className="rounded-xl px-3 py-1.5 text-xs font-semibold text-gray-500">Cancel</button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 whitespace-pre-line text-sm text-gray-600">{r.notes || <span className="text-gray-400">No notes</span>}</p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button disabled={busy === r.id} onClick={() => setEditing({ id: r.id, notes: r.notes ?? '' })}
                  className="rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-semibold">Edit notes</button>
                <button disabled={busy === r.id}
                  onClick={() => patch(r.id, { mandatory: !r.mandatory }, r.mandatory ? undefined : 'Make this update mandatory? Drivers on older builds will not be able to dismiss the update prompt.')}
                  className="rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-semibold">
                  {r.mandatory ? 'Make optional' : 'Make mandatory'}
                </button>
                <button disabled={busy === r.id}
                  onClick={() => patch(r.id, { active: !r.active }, r.active ? 'Hide this build from the store and from update prompts? The previous active build becomes current.' : undefined)}
                  className="rounded-xl border border-gray-300 px-3 py-1.5 text-xs font-semibold">
                  {r.active ? 'Hide from store' : 'Show in store'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
