'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, CheckCircle2, Loader2, LocateFixed, MapPin, Send, Trash2, XCircle } from 'lucide-react';
import { api } from '../../lib/api/client';
import Topbar from '../../components/Topbar';
import PlaceImage from '../../components/PlaceImage';

const ENTRANCE_KINDS = [['MAIN', 'Main entrance'], ['PICKUP', 'Pickup point'], ['SERVICE', 'Service door'], ['PARKING', 'Parking']];
const PHOTO_KINDS = [['STOREFRONT', 'Storefront'], ['ENTRANCE', 'Entrance'], ['SIGN', 'Sign'], ['INTERIOR', 'Inside'], ['DOCUMENT', 'Document']];
const BADGE: Record<string, string> = { UNVERIFIED: 'bg-gray-100 text-gray-600', PENDING: 'bg-amber-100 text-amber-700', VERIFIED: 'bg-emerald-100 text-emerald-700', REJECTED: 'bg-red-100 text-red-700' };

// Shrinks a phone photo before upload (the server compresses again and strips metadata).
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the photo'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not open the photo'));
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.75));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

function here(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This device cannot share its location'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => reject(new Error('Allow location access, then try again — stand at the spot you are marking')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  });
}

export default function LocationPage() {
  const router = useRouter();
  const [place, setPlace] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [form, setForm] = useState({ lat: '', lng: '', accuracyM: '', addressText: '', buildingName: '', floor: '', landmarks: '' });
  const [entranceKind, setEntranceKind] = useState('MAIN');
  const [entranceNote, setEntranceNote] = useState('');
  const [route, setRoute] = useState('');
  const [photoKind, setPhotoKind] = useState('STOREFRONT');
  const fileRef = useRef<HTMLInputElement>(null);

  const apply = useCallback((p: any) => {
    if (!p || p.empty) { setPlace(null); return; }
    setPlace(p);
    if (p) setForm({ lat: String(p.lat), lng: String(p.lng), accuracyM: p.accuracyM != null ? String(Math.round(p.accuracyM)) : '', addressText: p.addressText ?? '', buildingName: p.buildingName ?? '', floor: p.floor ?? '', landmarks: p.landmarks ?? '' });
  }, []);

  const load = useCallback(async () => {
    try { apply(await api.get<any>('/merchant/place')); } catch (e: any) { setErr(e?.message || 'Could not load'); } finally { setLoading(false); }
  }, [apply]);
  useEffect(() => { load(); }, [load]);

  // Photos process in the background; refresh while any is still processing.
  useEffect(() => {
    if (!place?.evidence?.some((e: any) => e.state === 'PROCESSING')) return;
    const t = setTimeout(load, 4000);
    return () => clearTimeout(t);
  }, [place, load]);

  const run = async (label: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(label); setErr(''); setMsg('');
    try { const r = await fn(); if (r && typeof r === 'object' && Array.isArray((r as any).evidence)) apply(r); else await load(); if (ok) setMsg(ok); }
    catch (e: any) { setErr(e?.message || 'Something went wrong'); }
    finally { setBusy(''); }
  };

  const useMyLocation = () => run('gps', async () => { const p = await here(); setForm((f) => ({ ...f, lat: p.lat.toFixed(6), lng: p.lng.toFixed(6), accuracyM: String(Math.round(p.accuracy)) })); });
  const save = () => run('save', () => api.put('/merchant/place', { ...form, lat: Number(form.lat), lng: Number(form.lng), accuracyM: form.accuracyM ? Number(form.accuracyM) : undefined }), 'Pin saved');
  const addEntrance = () => run('entrance', async () => { const p = await here(); return api.post('/merchant/place/entrances', { kind: entranceKind, lat: p.lat, lng: p.lng, description: entranceNote }); }, 'Entrance added at your current spot');
  const addRoute = () => run('route', () => api.post('/merchant/place/routes', { description: route }).then((r) => { setRoute(''); return r; }), 'Directions added');
  const upload = (f?: File | null) => { if (!f) return; run('photo', async () => api.post('/merchant/place/evidence', { kind: photoKind, data: await shrink(f) }), 'Photo uploaded — it is being prepared'); if (fileRef.current) fileRef.current.value = ''; };
  const submit = () => run('submit', () => api.post('/merchant/place/submit'), 'Sent for review');

  const editable = !place || place.status === 'DRAFT' || place.status === 'REJECTED';
  const input = 'w-full rounded-xl border border-gray-200 px-3 py-2.5 text-sm outline-none focus:border-zana-primary';
  const btn = 'rounded-xl bg-zana-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50';

  if (loading) return <div><Topbar title="Business location" subtitle="Help riders find you" /><div className="flex justify-center py-16 text-gray-500"><Loader2 className="animate-spin" /></div></div>;

  return (
    <div className="pb-24">
      <Topbar title="Business location" subtitle="Help riders find your exact door" />
      {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{err}</p>}
      {msg && <p className="mb-3 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{msg}</p>}

      {place && (
        <section className="mb-4 rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between"><h2 className="text-sm font-bold text-gray-900">Status · version {place.version}</h2><span className="rounded-full bg-gray-100 px-2.5 py-1 text-[11px] font-bold text-gray-700">{place.status}</span></div>
          {place.status === 'REJECTED' && place.rejectionReason && <p className="mt-2 rounded-lg bg-red-50 p-3 text-xs text-red-700">Zana asked for changes: {place.rejectionReason}</p>}
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {([['Pin', place.locationState], ['Entrances', place.entranceState], ['Directions', place.accessState], ['Photos', place.evidenceState]] as const).map(([l, s]) => (
              <div key={l} className="flex items-center justify-between rounded-lg border border-gray-100 px-3 py-2"><span className="text-gray-600">{l}</span><span className={'rounded-full px-2 py-0.5 text-[10px] font-bold ' + BADGE[s]}>{s}</span></div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2"><MapPin size={16} className="text-zana-primary" /><h2 className="text-sm font-bold text-gray-900">1. Pin your business</h2></div>
        <p className="mt-1 text-xs text-gray-500">Stand at your shop, then tap the button. Wait a few seconds outside for the most accurate pin.</p>
        <button type="button" disabled={!editable || busy === 'gps'} onClick={useMyLocation} className={btn + ' mt-3 flex items-center gap-2'}>{busy === 'gps' ? <Loader2 size={15} className="animate-spin" /> : <LocateFixed size={15} />} Use my current location</button>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <input className={input} placeholder="Latitude" inputMode="decimal" value={form.lat} disabled={!editable} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
          <input className={input} placeholder="Longitude" inputMode="decimal" value={form.lng} disabled={!editable} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
        </div>
        {form.accuracyM && <p className="mt-1 text-[11px] text-gray-500">GPS accuracy about {form.accuracyM} m{Number(form.accuracyM) > 40 ? ' — move outside and try again for a better pin' : ''}</p>}
        {form.lat && form.lng && <a className="mt-1 inline-block text-xs font-bold text-zana-primary underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${form.lat},${form.lng}`}>Check the pin on a map</a>}
        <input className={input + ' mt-3'} placeholder="Street or area (e.g. KG 11 Ave, Kimironko)" value={form.addressText} disabled={!editable} onChange={(e) => setForm({ ...form, addressText: e.target.value })} />
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input className={input} placeholder="Building name" value={form.buildingName} disabled={!editable} onChange={(e) => setForm({ ...form, buildingName: e.target.value })} />
          <input className={input} placeholder="Floor / shop no." value={form.floor} disabled={!editable} onChange={(e) => setForm({ ...form, floor: e.target.value })} />
        </div>
        <textarea className={input + ' mt-2'} rows={2} placeholder="Landmarks (e.g. opposite the blue pharmacy)" value={form.landmarks} disabled={!editable} onChange={(e) => setForm({ ...form, landmarks: e.target.value })} />
        <button type="button" disabled={busy === 'save' || !form.lat || !form.lng} onClick={save} className={btn + ' mt-3'}>{editable ? 'Save pin' : 'Start a new version'}</button>
        {!editable && <p className="mt-2 text-[11px] text-gray-500">This version is {place.status.toLowerCase()}. Saving again starts a new version and keeps the old one.</p>}
      </section>

      {place && (
        <>
          <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-gray-900">2. Entrances</h2>
            <p className="mt-1 text-xs text-gray-500">Walk to each door or pickup point and add it from there.</p>
            <ul className="mt-2 space-y-2">
              {place.entrances.map((e: any) => (
                <li key={e.id} className="flex items-start justify-between rounded-xl border border-gray-100 p-3 text-sm"><div><b>{ENTRANCE_KINDS.find((k) => k[0] === e.kind)?.[1]}</b><p className="text-xs text-gray-500">{e.description || 'No note'} · {e.lat.toFixed(5)}, {e.lng.toFixed(5)}</p></div>{editable && <button aria-label="Remove entrance" onClick={() => run('rm', () => api.delete(`/merchant/place/entrances/${e.id}`))} className="text-red-500"><Trash2 size={16} /></button>}</li>
              ))}
            </ul>
            {editable && (
              <div className="mt-3 space-y-2">
                <select className={input} value={entranceKind} onChange={(e) => setEntranceKind(e.target.value)}>{ENTRANCE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <input className={input} placeholder="Note (e.g. green gate on the side street)" value={entranceNote} onChange={(e) => setEntranceNote(e.target.value)} />
                <button type="button" disabled={busy === 'entrance'} onClick={addEntrance} className={btn}>Add entrance here</button>
              </div>
            )}
          </section>

          <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-gray-900">3. How to get to the door</h2>
            <ul className="mt-2 space-y-2">{place.accessRoutes.map((r: any) => (<li key={r.id} className="flex items-start justify-between rounded-xl border border-gray-100 p-3 text-sm"><p>{r.description}</p>{editable && <button aria-label="Remove directions" onClick={() => run('rm', () => api.delete(`/merchant/place/routes/${r.id}`))} className="text-red-500"><Trash2 size={16} /></button>}</li>))}</ul>
            {editable && <><textarea className={input + ' mt-2'} rows={3} placeholder="e.g. Turn right after the church, motorbikes can enter through the back lane" value={route} onChange={(e) => setRoute(e.target.value)} /><button type="button" disabled={!route.trim() || busy === 'route'} onClick={addRoute} className={btn + ' mt-2'}>Add directions</button></>}
          </section>

          <section className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
            <h2 className="text-sm font-bold text-gray-900">4. Photos</h2>
            <p className="mt-1 text-xs text-gray-500">Photos are private. Only Zana staff see them; riders see a small verified preview at most.</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {place.evidence.map((e: any) => (
                <div key={e.id} className="relative">
                  <PlaceImage src={e.thumbUrl} alt={e.kind} className="h-24 w-full rounded-xl" />
                  <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[9px] font-bold text-white">{e.kind}</span>
                  {editable && <button aria-label="Remove photo" onClick={() => run('rm', () => api.delete(`/merchant/place/evidence/${e.id}`))} className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-red-500"><Trash2 size={12} /></button>}
                </div>
              ))}
            </div>
            {editable && (
              <div className="mt-3 flex gap-2">
                <select className={input} value={photoKind} onChange={(e) => setPhotoKind(e.target.value)}>{PHOTO_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <label className={btn + ' flex shrink-0 cursor-pointer items-center gap-2' + (busy === 'photo' ? ' opacity-50' : '')}>
                  {busy === 'photo' ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />} Add
                  <input ref={fileRef} type="file" accept="image/*" className="hidden" disabled={busy === 'photo'} onChange={(e) => upload(e.target.files?.[0])} />
                </label>
              </div>
            )}
          </section>

          {editable && (
            <button type="button" disabled={busy === 'submit'} onClick={submit} className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3.5 text-sm font-bold text-white disabled:opacity-50"><Send size={16} /> Send for Zana review</button>
          )}
          {place.status === 'SUBMITTED' && <p className="mt-4 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-800"><Loader2 size={14} /> Zana is reviewing your location. We will update this page.</p>}
          {place.status === 'VERIFIED' && <p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 size={14} /> Verified — riders and drivers will use your exact entrance.</p>}
          {place.status === 'REJECTED' && <p className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800"><XCircle size={14} /> Fix the items above, then send it again.</p>}
        </>
      )}
      <button type="button" onClick={() => router.push('/profile')} className="mt-4 text-xs font-bold text-gray-500 underline">Back to profile</button>
    </div>
  );
}
