'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import AdminShell from '../../../components/AdminShell';
import { assignRideToRider, getRideDispatchCandidates, getRideDispatchOverview } from '../../../lib/api/admin';
import { loadGoogleMaps } from '../../../lib/mapsLoader';
import { AlertTriangle, CheckCircle2, MapPin, Phone, RefreshCw, Users, X } from 'lucide-react';

const KIGALI = { lat: -1.9536, lng: 30.0605 };
const dot = (fill: string, size = 14) => ({ path: 0 as any, scale: size / 2, fillColor: fill, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 });
const mins = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

export default function RideDispatchPage() {
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const riderMarkers = useRef<Map<string, any>>(new Map());
  const reqMarkers = useRef<Map<string, any>>(new Map());
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [loadingCand, setLoadingCand] = useState(false);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const knownAttention = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try { setData(await getRideDispatchOverview()); setError(''); }
    catch (e: any) { setError(e?.message ?? 'Dispatch feed unavailable'); }
  }, []);
  useEffect(() => { refresh(); const t = setInterval(refresh, 4000); return () => clearInterval(t); }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleMaps().then(() => {
      if (cancelled || !mapEl.current || map.current) return;
      const G = (window as any).google.maps;
      map.current = new G.Map(mapEl.current, { center: KIGALI, zoom: 12, streetViewControl: false, clickableIcons: false, gestureHandling: 'greedy' });
      setReady(true);
    }).catch((e: any) => setError(e?.message ?? 'Google Maps could not be loaded'));
    return () => { cancelled = true; };
  }, []);

  const requests: any[] = data?.requests ?? [];
  const riders: any[] = data?.riders ?? [];
  const selected = requests.find((r) => r.id === selectedId) ?? null;

  // Beep once whenever a new ride needs attention.
  useEffect(() => {
    const fresh = requests.filter((r) => r.needsAttention && !knownAttention.current.has(r.id));
    requests.forEach((r) => { if (r.needsAttention) knownAttention.current.add(r.id); });
    if (fresh.length && knownAttention.current.size > fresh.length) {
      try {
        const A = (window as any).AudioContext || (window as any).webkitAudioContext;
        const c = new A(); const o = c.createOscillator(); o.connect(c.destination); o.frequency.value = 880;
        o.start(); setTimeout(() => { o.stop(); c.close(); }, 350);
      } catch {}
    }
  }, [requests]);

  // Markers
  useEffect(() => {
    if (!ready || !map.current || !data) return;
    const G = (window as any).google.maps;
    const circle = G.SymbolPath.CIRCLE;
    const seenR = new Set<string>();
    riders.forEach((r) => {
      if (r.lat == null || r.lng == null) return;
      seenR.add(r.id);
      const pos = { lat: Number(r.lat), lng: Number(r.lng) };
      const color = r.status === 'BUSY' ? '#F59E0B' : '#00A082';
      let m = riderMarkers.current.get(r.id);
      if (!m) {
        m = new G.Marker({ map: map.current, position: pos, title: `${r.name} · ${r.status}`, icon: { ...dot(color, 16), path: circle }, zIndex: 10 });
        riderMarkers.current.set(r.id, m);
      } else { m.setPosition(pos); m.setIcon({ ...dot(color, 16), path: circle }); }
    });
    riderMarkers.current.forEach((m, id) => { if (!seenR.has(id)) { m.setMap(null); riderMarkers.current.delete(id); } });

    const seenQ = new Set<string>();
    requests.forEach((q) => {
      seenQ.add(q.id);
      const pos = { lat: Number(q.pickupLat), lng: Number(q.pickupLng) };
      const color = q.needsAttention ? '#DC2626' : '#2563EB';
      const icon = { ...dot(color, q.id === selectedId ? 28 : 22), path: circle };
      let m = reqMarkers.current.get(q.id);
      if (!m) {
        m = new G.Marker({ map: map.current, position: pos, title: `${q.customerName} · waiting ${mins(q.waitingSeconds)}`, icon, zIndex: 100 });
        m.addListener('click', () => setSelectedId(q.id));
        reqMarkers.current.set(q.id, m);
      } else { m.setPosition(pos); m.setIcon(icon); }
    });
    reqMarkers.current.forEach((m, id) => { if (!seenQ.has(id)) { m.setMap(null); reqMarkers.current.delete(id); } });
  }, [data, ready, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load nearest riders for the selected ride and keep them fresh.
  useEffect(() => {
    if (!selectedId) { setCandidates([]); return; }
    let live = true;
    const load = () => getRideDispatchCandidates(selectedId).then((c) => { if (live) setCandidates(c); }).catch(() => {});
    setLoadingCand(true);
    getRideDispatchCandidates(selectedId).then((c) => { if (live) setCandidates(c); }).catch(() => {}).finally(() => { if (live) setLoadingCand(false); });
    const t = setInterval(load, 5000);
    return () => { live = false; clearInterval(t); };
  }, [selectedId]);

  const pick = (q: any) => {
    setSelectedId(q.id);
    if (map.current) { map.current.panTo({ lat: Number(q.pickupLat), lng: Number(q.pickupLng) }); map.current.setZoom(14); }
  };

  const assign = async (rider: any) => {
    if (!selected) return;
    if (!window.confirm(`Assign this ride to ${rider.name} (${rider.distanceKm} km away)? Only do this after they have agreed by phone.`)) return;
    setAssigning(rider.id);
    try {
      await assignRideToRider(selected.id, rider.id);
      setNotice(`Assigned to ${rider.name}. The ride is now on their app.`);
      setSelectedId(null);
      refresh();
    } catch (e: any) {
      setNotice(e?.message === 'ALREADY_ASSIGNED' ? 'That ride was already taken by another rider.' : (e?.message ?? 'Could not assign the ride'));
      refresh();
    } finally { setAssigning(null); }
  };

  const k = data?.kpis ?? {};
  return (
    <AdminShell>
      <div className="flex flex-col gap-3 h-[calc(100vh-40px)] min-h-[700px]">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Ride Dispatch</h1>
            <p className="text-xs text-gray-500 mt-1">Rides waiting for a rider. Call the closest rider, then assign the ride to them. Updates every 4s.</p>
          </div>
          <button onClick={refresh} className="px-3 py-2 rounded-lg bg-white border border-gray-200 text-xs font-bold flex items-center gap-2"><RefreshCw size={14} /> Refresh</button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[['Riders online', k.onlineRiders ?? 0], ['On a ride', k.busyRiders ?? 0], ['Rides waiting', k.waitingRides ?? 0], ['Need attention', k.needAttention ?? 0]].map(([l, v]: any) => (
            <div key={l} className={'rounded-xl border px-4 py-3 ' + (l === 'Need attention' && v > 0 ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100')}>
              <p className="text-[10px] uppercase font-black tracking-wide text-gray-400">{l}</p>
              <p className="text-2xl font-black text-gray-900 mt-1">{v}</p>
            </div>
          ))}
        </div>
        {notice && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold px-4 py-2 flex justify-between"><span>{notice}</span><button onClick={() => setNotice('')}><X size={14} /></button></div>}
        {error && <div className="rounded-xl bg-red-50 text-red-700 text-xs p-3">{error}</div>}
        <div className="flex-1 min-h-0 grid lg:grid-cols-[1fr_400px] gap-3">
          <div className="relative rounded-2xl overflow-hidden border border-gray-200 bg-gray-200">
            <div ref={mapEl} className="absolute inset-0" />
            <div className="absolute top-3 left-3 bg-white/95 rounded-xl px-3 py-2 text-[11px] font-semibold shadow-sm">
              <span className="text-red-600">●</span> Needs a rider &nbsp; <span className="text-blue-600">●</span> Waiting &nbsp; <span className="text-emerald-600">●</span> Rider free &nbsp; <span className="text-amber-500">●</span> Rider busy
            </div>
            {!ready && <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-500">Loading map…</div>}
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden flex flex-col">
            {!selected ? (
              <div className="flex-1 overflow-auto">
                <p className="px-4 pt-4 pb-2 text-[10px] font-black uppercase tracking-wide text-gray-400">Waiting for a rider ({requests.length})</p>
                {requests.length === 0 && <p className="px-4 py-6 text-xs text-gray-400 flex items-center gap-2"><CheckCircle2 size={14} /> No rides are waiting.</p>}
                {requests.map((q) => (
                  <button key={q.id} onClick={() => pick(q)} className={'w-full text-left px-4 py-3 border-b border-gray-50 hover:bg-gray-50 ' + (q.needsAttention ? 'bg-red-50/60' : '')}>
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-black text-gray-900">{q.customerName}</span>
                      <span className={'text-[10px] font-black ' + (q.needsAttention ? 'text-red-600' : 'text-gray-500')}>waiting {mins(q.waitingSeconds)}</span>
                    </div>
                    <p className="text-[11px] text-gray-600 mt-1 flex gap-1"><MapPin size={12} className="mt-0.5 shrink-0" />{q.pickupAddress}</p>
                    <p className="text-[11px] mt-1">
                      {q.noRiderNearby
                        ? <span className="text-red-600 font-bold flex items-center gap-1"><AlertTriangle size={12} />{q.nearestRiderKm == null ? 'No rider online' : `No rider within ${data?.autoRadiusKm} km · nearest ${q.nearestRiderKm} km`}</span>
                        : <span className="text-gray-500">Nearest rider {q.nearestRiderKm} km · {q.pendingOffers} offer(s) out</span>}
                    </p>
                  </button>
                ))}
                <p className="px-4 pt-4 pb-2 text-[10px] font-black uppercase tracking-wide text-gray-400 flex items-center gap-1"><Users size={12} /> All riders ({riders.length})</p>
                {riders.map((r) => (
                  <div key={r.id} className="px-4 py-2 border-b border-gray-50 flex justify-between text-[11px]">
                    <span className="font-bold text-gray-800">{r.name}</span>
                    <span className={r.status === 'BUSY' ? 'text-amber-600 font-black' : 'text-emerald-700 font-black'}>{r.status}{r.locationFresh ? '' : ' · stale GPS'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex-1 overflow-auto">
                <div className="p-4 border-b border-gray-100">
                  <div className="flex justify-between"><p className="font-black text-sm">{selected.customerName}</p><button onClick={() => setSelectedId(null)} className="text-xs text-gray-400">Back</button></div>
                  {selected.customerPhone && <a href={`tel:${selected.customerPhone}`} className="text-xs text-blue-600 font-bold flex items-center gap-1 mt-1"><Phone size={12} />{selected.customerPhone}</a>}
                  <p className="text-[11px] text-gray-600 mt-2">From: {selected.pickupAddress}</p>
                  <p className="text-[11px] text-gray-600">To: {selected.destinationAddress}</p>
                  <p className="text-[11px] text-gray-500 mt-1">{selected.serviceType} · {Number(selected.fare ?? 0).toLocaleString()} RWF · {selected.paymentMethod} · waiting {mins(selected.waitingSeconds)}</p>
                </div>
                <p className="px-4 pt-3 pb-1 text-[10px] font-black uppercase tracking-wide text-gray-400">Closest riders (call, then assign)</p>
                {loadingCand && candidates.length === 0 && <p className="px-4 py-3 text-xs text-gray-400">Finding riders…</p>}
                {!loadingCand && candidates.length === 0 && <p className="px-4 py-3 text-xs text-gray-400">No online rider with a GPS position for this service.</p>}
                {candidates.map((c) => (
                  <div key={c.id} className="px-4 py-3 border-b border-gray-50">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-black text-gray-900">{c.name}</span>
                      <span className="text-xs font-black text-gray-800">{c.distanceKm} km · ~{c.etaMinutes} min</span>
                    </div>
                    <p className="text-[10px] text-gray-500 mt-0.5">{c.plate || c.serviceType} · {c.status}{c.outsideAutoRadius ? ' · outside normal radius' : ''}{c.locationFresh ? '' : ' · stale GPS'}</p>
                    <div className="flex gap-2 mt-2">
                      {c.phone && <a href={`tel:${c.phone}`} className="flex-1 text-center px-3 py-2 rounded-lg bg-gray-100 text-[11px] font-bold flex items-center justify-center gap-1"><Phone size={12} />{c.phone}</a>}
                      <button disabled={!c.assignable || assigning !== null} onClick={() => assign(c)} className="flex-1 px-3 py-2 rounded-lg bg-zana-primary text-white text-[11px] font-black disabled:opacity-40">
                        {assigning === c.id ? 'Assigning…' : c.assignable ? 'Assign ride' : 'On a ride'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
