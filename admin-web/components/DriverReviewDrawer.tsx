'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Check, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api/client';
import { approveDriver, rejectDriver, verifyDriverDocument, setDriverVehiclePicture } from '../lib/api/admin';
import VehiclePicker from './VehiclePicker';
import SecureImage from './SecureImage';
import { StatusBadge } from './ui';

const REQUIRED_PERSONAL = ['Driving licence', 'National ID'];
const REQUIRED_VEHICLE = ['Vehicle registration', 'Insurance certificate'];
const PHOTO = 'Profile photo';

const state = (d: any) => d.reviewStatus === 'REJECTED' ? 'REJECTED' : (d.reviewStatus === 'VERIFIED' || d.verified) ? 'VERIFIED' : 'PENDING';
const expiry = (d: any) => {
  if (!d.expiresAt) return null;
  const left = new Date(d.expiresAt).getTime() - Date.now();
  return left < 0 ? 'expired' : left < 30 * 86400000 ? 'soon' : 'ok';
};

// Everything a driver has uploaded, in one place, with approve / reject on each file.
export default function DriverReviewDrawer({ driver, onClose, onChanged }: { driver: any; onClose: () => void; onChanged: () => void }) {
  const [docs, setDocs] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [editCar, setEditCar] = useState(false);

  const load = useCallback(() => {
    api.get<any[]>(`/admin/drivers/${driver.id}/documents`).then(d => setDocs((d || []).filter(x => !x.supersededAt))).catch(e => setError(e?.message || 'Could not load documents'));
  }, [driver.id]);
  useEffect(() => { load(); }, [load]);

  const run = async (key: string, fn: () => Promise<any>) => {
    setBusy(key); setError('');
    try { await fn(); await load(); onChanged(); } catch (e: any) { setError(e?.message || 'That did not work'); } finally { setBusy(''); }
  };

  const personal = (docs || []).filter(d => !d.vehicleId && d.label !== PHOTO);
  const vehicle = (docs || []).filter(d => d.vehicleId);
  const photo = (docs || []).find(d => d.label === PHOTO);
  const missing = docs ? [
    ...REQUIRED_PERSONAL.filter(l => !personal.some(d => d.label === l)),
    ...REQUIRED_VEHICLE.filter(l => !vehicle.some(d => d.label === l)),
    ...(photo ? [] : [PHOTO]),
  ] : [];
  const unverified = (docs || []).filter(d => state(d) !== 'VERIFIED').length;
  const name = `${driver.user?.firstName || ''} ${driver.user?.lastName || ''}`.trim() || 'Driver';

  const card = (d: any) => {
    const ex = expiry(d); const st = state(d);
    return (
      <div key={d.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <SecureImage docId={d.id} fileUrl={d.fileUrl} alt={d.label} className="h-40 w-full" />
        <div className="space-y-2 p-3">
          <div className="flex items-start justify-between gap-2"><span className="text-sm font-bold text-slate-900">{d.label}</span><StatusBadge status={st} /></div>
          <p className="text-xs text-slate-500">Uploaded {new Date(d.createdAt).toLocaleDateString()}{d.expiresAt ? ` · Expires ${new Date(d.expiresAt).toLocaleDateString()}` : ''}</p>
          {ex === 'expired' && <p className="rounded-md bg-rose-50 px-2 py-1 text-xs font-bold text-rose-700">Expired. This driver cannot go online until it is replaced.</p>}
          {ex === 'soon' && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">Expires within 30 days</p>}
          {!d.expiresAt && ['Driving licence', 'National ID'].includes(d.label) && <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-bold text-amber-700">No expiry date recorded</p>}
          {d.rejectionReason && st === 'REJECTED' && <p className="text-xs text-rose-700">Reason: {d.rejectionReason}</p>}
          {rejecting === d.id ? (
            <div className="space-y-2">
              <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Why? (the driver will see this)" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <div className="flex gap-2">
                <button disabled={busy === d.id || reason.trim().length < 5} onClick={() => run(d.id, async () => { await verifyDriverDocument(d.id, false, reason.trim()); setRejecting(null); setReason(''); })} className="flex-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">Send rejection</button>
                <button onClick={() => { setRejecting(null); setReason(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Cancel</button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button disabled={busy === d.id || st === 'VERIFIED' || ex === 'expired'} onClick={() => run(d.id, () => verifyDriverDocument(d.id, true, 'Checked by admin'))} className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-40">Approve</button>
              <button disabled={busy === d.id} onClick={() => { setRejecting(d.id); setReason(''); }} className="flex-1 rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-40">Reject</button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" onClick={onClose}>
      <div className="flex h-full w-full max-w-2xl flex-col bg-slate-50 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white p-4">
          <div className="flex items-center gap-3">
            {photo?.fileUrl ? <SecureImage docId={photo.id} fileUrl={photo.fileUrl} alt="Profile" className="h-14 w-14 rounded-full" /> : <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-lg font-black text-slate-400">{name[0]}</div>}
            <div>
              <h2 className="text-lg font-black text-slate-900">{name}</h2>
              <p className="text-xs text-slate-500">{driver.user?.phone} · {driver.vehicle || 'No vehicle'} {driver.plate ? `· ${driver.plate}` : ''}</p>
              <div className="mt-1 flex gap-1.5"><StatusBadge status={driver.approvalStatus} /><StatusBadge status={driver.onlineStatus} /></div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4">
          {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
          {!docs ? <p className="py-10 text-center text-sm text-slate-500">Loading uploads…</p> : (<>
            {missing.length > 0 && <div className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><AlertTriangle size={16} className="mt-0.5 shrink-0" /><span><b>Not uploaded yet:</b> {missing.join(', ')}</span></div>}
            {docs.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">This driver has not uploaded anything yet.</p>}
            <section>
              <div className="flex items-center justify-between"><h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Car shown to customers</h3><button onClick={() => setEditCar(v => !v)} className="text-xs font-bold text-emerald-700">{editCar ? 'Close' : 'Change'}</button></div>
              <p className="mt-1 text-sm text-slate-700">{driver.vehicleMake ? `${driver.vehicleMake} ${driver.vehicleModel}${driver.vehicleColor ? ' · ' + driver.vehicleColor : ''}` : (driver.vehicle || 'Not chosen yet')}</p>
              {editCar && <div className="mt-2 rounded-xl border border-slate-200 bg-white p-3"><VehiclePicker initial={{ make: driver.vehicleMake, model: driver.vehicleModel, color: driver.vehicleColor, bodyType: driver.vehicleBodyType }} saving={busy === 'car'} onSave={c => run('car', async () => { await setDriverVehiclePicture(driver.id, c); setEditCar(false); })} /></div>}
            </section>
            {photo && <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Profile photo (shown to customers once approved)</h3><div className="grid gap-3 sm:grid-cols-2">{card(photo)}</div></section>}
            {personal.length > 0 && <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Identity documents</h3><div className="grid gap-3 sm:grid-cols-2">{personal.map(card)}</div></section>}
            {vehicle.length > 0 && <section><h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Vehicle documents and photos</h3><div className="grid gap-3 sm:grid-cols-2">{vehicle.map(card)}</div></section>}
          </>)}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">{docs ? (unverified === 0 && docs.length > 0 ? 'Every upload is approved.' : `${unverified} upload${unverified === 1 ? '' : 's'} still to approve`) : ''}</p>
          <div className="flex gap-2">
            {driver.approvalStatus === 'PENDING' && <button disabled={!!busy} onClick={() => run('d', async () => { await rejectDriver(driver.id); onClose(); })} className="rounded-lg border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700">Reject driver</button>}
            {driver.approvalStatus !== 'APPROVED' && <button disabled={!!busy} onClick={() => run('d', async () => { await approveDriver(driver.id); onClose(); })} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white"><Check size={14} />Approve driver</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
