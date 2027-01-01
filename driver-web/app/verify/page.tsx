'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Camera, Check, Clock, X, ShieldCheck, Bike, CarFront, MapPin, Sun, Frame, Type } from 'lucide-react';
import { api } from '../../lib/api/client';
import GuidedCamera, { Capture, GuideKind } from '../../components/GuidedCamera';

type Shot = { key: string; label: string; title: string; hint: string; guide: GuideKind; driverLevel?: boolean; status: 'MISSING' | 'PENDING' | 'VERIFIED' | 'REJECTED'; rejectionReason?: string | null };
type Plan = { vehicleId: string; vehicleType: string; plate: string; selfie: Shot; shots: Shot[]; done: number; total: number; complete: boolean };
type Vehicle = { id: string; vehicleType: string; plate: string; make?: string | null; status: string };

const rules = [
  { icon: Camera, title: 'Camera only', text: 'Photos are taken live. Gallery photos are not accepted, so we know it is your vehicle today.' },
  { icon: MapPin, title: 'Time and place are saved', text: 'We record when and where each photo was taken.' },
  { icon: Frame, title: 'Follow the dotted frame', text: 'Line your vehicle up with the outline on the screen.' },
  { icon: Sun, title: 'Good light, no blur', text: 'The shutter only works when the picture is bright and sharp.' },
  { icon: Type, title: 'Plate must be readable', text: 'Stand close enough that the number plate is clear.' },
];

export default function VerifyAtHome() {
  const router = useRouter();
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [started, setStarted] = useState(false);
  const [active, setActive] = useState<Shot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<Vehicle[]>('/driver/vehicles').then(v => {
      const list = v ?? [];
      setVehicles(list);
      if (list.length === 1) setVehicleId(list[0].id);
    }).catch((e: any) => { setVehicles([]); setError(e?.message || 'Could not load your vehicles.'); });
  }, []);

  const loadPlan = useCallback(async (id: string) => {
    try { setPlan(await api.get<Plan>('/driver/verification/plan?vehicleId=' + id)); }
    catch (e: any) { setError(e?.message || 'Could not load the photo list.'); }
  }, []);
  useEffect(() => { if (vehicleId) loadPlan(vehicleId); }, [vehicleId, loadPlan]);

  const upload = async (shot: Shot, dataUrl: string, capture: Capture) => {
    if (!vehicleId) return;
    setBusy(true); setError('');
    try {
      await api.post('/driver/documents', { label: shot.label, imageBase64: dataUrl, ...(shot.driverLevel ? {} : { vehicleId }), capture });
      setActive(null);
      await loadPlan(vehicleId);
    } catch (e: any) { setActive(null); setError(e?.message || 'Upload failed. Check your connection and try again.'); }
    finally { setBusy(false); }
  };

  const all = plan ? [plan.selfie, ...plan.shots] : [];
  const next = all.find(s => s.status === 'MISSING' || s.status === 'REJECTED');
  const Icon = plan?.vehicleType === 'MOTORCYCLE' || plan?.vehicleType === 'BICYCLE' ? Bike : CarFront;

  return (
    <div className="min-h-screen bg-[#f6f8f5] pb-28">
      <div className="flex items-center gap-3 px-4 pb-3 pt-5">
        <button onClick={() => router.back()} aria-label="Back" className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-sm"><ArrowLeft size={20} /></button>
        <div><p className="text-lg font-black text-gray-900">Verify from home</p><p className="text-xs font-semibold text-gray-500">No office visit. About 5 minutes.</p></div>
      </div>

      {error && <div className="mx-4 mb-3 rounded-2xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{error}</div>}

      {vehicles === null && <p className="px-5 py-10 text-center text-sm font-semibold text-gray-400">Loading…</p>}

      {vehicles && vehicles.length === 0 && (
        <div className="mx-4 rounded-2xl bg-white p-5 text-sm font-semibold text-gray-700 shadow-sm">Add your vehicle first in Documents, then come back to verify it.
          <button onClick={() => router.push('/documents')} className="mt-3 h-12 w-full rounded-xl bg-[#00A082] font-black text-white">Go to Documents</button></div>
      )}

      {vehicles && vehicles.length > 1 && !vehicleId && (
        <div className="space-y-3 px-4">
          <p className="text-sm font-black text-gray-900">Which vehicle are you verifying?</p>
          {vehicles.map(v => (
            <button key={v.id} onClick={() => setVehicleId(v.id)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm">
              {v.vehicleType === 'CAR' ? <CarFront size={26} className="text-[#00A082]" /> : <Bike size={26} className="text-[#00A082]" />}
              <div className="flex-1"><p className="font-black text-gray-900">{v.plate}</p><p className="text-xs font-semibold text-gray-500">{v.make || v.vehicleType}</p></div>
            </button>
          ))}
        </div>
      )}

      {plan && !started && (
        <div className="px-4">
          <div className="mb-4 flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm"><Icon size={28} className="text-[#00A082]" /><div className="flex-1"><p className="font-black text-gray-900">{plan.plate}</p><p className="text-xs font-semibold text-gray-500">{plan.total} photos · {plan.done} done</p></div></div>
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <p className="mb-3 text-sm font-black text-gray-900">How the camera works</p>
            {rules.map(r => (
              <div key={r.title} className="mb-3 flex gap-3 last:mb-0"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e4f2ec] text-[#0f7a55]"><r.icon size={19} /></div><div><p className="text-sm font-black text-gray-900">{r.title}</p><p className="text-xs font-medium leading-snug text-gray-500">{r.text}</p></div></div>
            ))}
          </div>
          <button onClick={() => setStarted(true)} className="mt-4 h-14 w-full rounded-2xl bg-[#0f7a55] text-base font-black text-white shadow-lg">{plan.done ? 'Continue' : 'Allow camera and start'}</button>
        </div>
      )}

      {plan && started && (
        <div className="px-4">
          <div className="mb-3 rounded-2xl bg-[#17342b] p-4 text-white"><p className="text-xs font-bold opacity-70">Your progress</p><p className="text-2xl font-black">{plan.done} of {plan.total} done</p><div className="mt-2 h-1.5 rounded-full bg-white/20"><div className="h-1.5 rounded-full bg-[#7fe0b8]" style={{ width: `${(plan.done / plan.total) * 100}%` }} /></div></div>
          <div className="grid grid-cols-2 gap-2.5">
            {all.map((s, i) => {
              const done = s.status === 'PENDING' || s.status === 'VERIFIED';
              return (
                <button key={s.key} onClick={() => setActive(s)} disabled={busy}
                  className={'flex h-24 flex-col items-center justify-center gap-1 rounded-2xl border text-center shadow-sm ' + (s.status === 'REJECTED' ? 'border-red-300 bg-red-50' : done ? 'border-[#0f7a55]/30 bg-[#e4f2ec]' : 'border-dashed border-gray-300 bg-white')}>
                  {s.status === 'REJECTED' ? <X size={20} className="text-red-500" /> : done ? (s.status === 'VERIFIED' ? <Check size={20} className="text-[#0f7a55]" /> : <Clock size={20} className="text-amber-600" />) : <Camera size={20} className="text-gray-400" />}
                  <span className="text-xs font-black text-gray-900">{i === 0 ? 'Live selfie' : s.title}</span>
                  <span className="text-[10px] font-semibold text-gray-500">{s.status === 'REJECTED' ? 'Retake needed' : s.status === 'VERIFIED' ? 'Verified' : s.status === 'PENDING' ? 'Under review' : 'Tap to take'}</span>
                </button>
              );
            })}
          </div>
          {all.some(s => s.status === 'REJECTED' && s.rejectionReason) && <div className="mt-3 rounded-2xl bg-red-50 p-3 text-xs font-semibold text-red-700">{all.filter(s => s.status === 'REJECTED' && s.rejectionReason).map(s => <p key={s.key}><b>{s.title}:</b> {s.rejectionReason}</p>)}</div>}
          {plan.complete
            ? <div className="mt-4 flex items-start gap-3 rounded-2xl bg-[#e4f2ec] p-4"><ShieldCheck className="mt-0.5 text-[#0f7a55]" size={22} /><div><p className="font-black text-gray-900">All photos sent</p><p className="text-xs font-medium text-gray-600">Zana is reviewing them. We will tell you the moment it is done.</p></div></div>
            : next && <button onClick={() => setActive(next)} disabled={busy} className="mt-4 h-14 w-full rounded-2xl bg-[#0f7a55] text-base font-black text-white shadow-lg disabled:opacity-50">Take next photo: {next.title}</button>}
        </div>
      )}

      {active && (
        <GuidedCamera key={active.key} title={active.title} hint={active.hint} guide={active.guide} shotKey={active.key}
          facing={active.guide === 'selfie' ? 'user' : 'environment'}
          step={plan ? `${all.findIndex(s => s.key === active.key) + 1} OF ${plan.total}` : undefined}
          onCapture={(url, capture) => upload(active, url, capture)} onClose={() => setActive(null)} />
      )}
    </div>
  );
}
