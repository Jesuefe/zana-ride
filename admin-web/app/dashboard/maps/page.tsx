'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api/client';
import { PageHeader, StatusTabs, EmptyState } from '../../../components/ui';

type Health = {
  valhalla: { ok: boolean; ms: number | null }; tiles: { ok: boolean; ms: number | null }; db: { ok: boolean; ms: number | null };
  traffic: { segments: number; tracking: number; pings: number; rejected: number; matched: number; failed: number; lastRun: number; valhalla: boolean; driversSharing: number; historyRows: number };
  reports: { active: number; last24h: number }; places: { pending: number; approved: number }; checkedAt: string;
};
type Report = { id: string; kind: string; group: string; lat: number; lng: number; createdAt: string; expiresAt: string; confirms: number; gone: number; wrong: number; verification: string; status: string; dismissReason?: string | null; reporterDriverId: string };
type Place = { id: string; name: string; category: string; lat: number; lng: number; instructions?: string | null; status: string; createdByRole: string; createdAt: string };

const CATS = ['PICKUP_POINT', 'LANDMARK', 'PARKING', 'FUEL', 'PHARMACY', 'RESTAURANT', 'SHOP', 'HOSPITAL', 'HOTEL', 'AIRPORT', 'SCHOOL', 'PUBLIC'];
const say = (e: any) => String(e?.message ?? 'That did not work');
const when = (d?: string | null) => (d ? new Date(d).toLocaleString('en-GB', { timeZone: 'Africa/Kigali', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
const field = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';

function Dot({ ok }: { ok: boolean }) { return <span className={`inline-block h-2.5 w-2.5 rounded-full ${ok ? 'bg-emerald-500' : 'bg-red-500'}`} />; }
function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-1 text-2xl font-black text-slate-900">{value}</p>{sub && <p className="mt-0.5 text-[11px] text-slate-400">{sub}</p>}</div>;
}

function HealthTab() {
  const [h, setH] = useState<Health | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => { try { setH(await api.get<Health>('/admin/maps/health')); setErr(''); } catch (e) { setErr(say(e)); } }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);
  if (err) return <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{err}</p>;
  if (!h) return <p className="text-sm text-slate-500">Loading…</p>;
  const ms = (x: { ms: number | null }) => (x.ms == null ? 'no answer' : `${x.ms} ms`);
  const last = h.traffic.lastRun ? Math.round((Date.now() - h.traffic.lastRun) / 1000) : null;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Routing (Valhalla)" value={<span className="flex items-center gap-2"><Dot ok={h.valhalla.ok} />{h.valhalla.ok ? 'Up' : 'Down'}</span>} sub={ms(h.valhalla)} />
        <Stat label="Map tiles" value={<span className="flex items-center gap-2"><Dot ok={h.tiles.ok} />{h.tiles.ok ? 'Up' : 'Down'}</span>} sub={ms(h.tiles)} />
        <Stat label="Database" value={<span className="flex items-center gap-2"><Dot ok={h.db.ok} />{h.db.ok ? 'Up' : 'Down'}</span>} sub={ms(h.db)} />
        <Stat label="Traffic processor" value={<span className="flex items-center gap-2"><Dot ok={h.traffic.valhalla && (last == null || last < 120)} />{h.traffic.valhalla ? 'Running' : 'Off'}</span>} sub={last == null ? 'not run yet' : `last run ${last}s ago`} />
      </div>
      <h2 className="text-sm font-black text-slate-900">Live traffic</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Drivers sharing" value={h.traffic.driversSharing} sub="agreed to share" />
        <Stat label="Drivers tracked now" value={h.traffic.tracking} />
        <Stat label="Road segments with data" value={h.traffic.segments} sub="last 15 minutes" />
        <Stat label="GPS pings received" value={h.traffic.pings} sub={`${h.traffic.rejected} rejected`} />
        <Stat label="Matched to roads" value={h.traffic.matched} sub={`${h.traffic.failed} failed`} />
        <Stat label="History rows" value={h.traffic.historyRows} sub="kept 180 days" />
      </div>
      <p className="text-xs text-slate-500">Counts reset when the server restarts. This page shows no driver locations. A road shows a colour only when at least 2 different drivers agree; otherwise it is grey.</p>
      <h2 className="text-sm font-black text-slate-900">Reports and places</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active road reports" value={h.reports.active} /><Stat label="Reports in 24 h" value={h.reports.last24h} />
        <Stat label="Places awaiting review" value={h.places.pending} /><Stat label="Approved places" value={h.places.approved} />
      </div>
      <p className="text-[11px] text-slate-400">Checked {when(h.checkedAt)}. Refreshes every 15 seconds.</p>
    </div>
  );
}

function IncidentsTab() {
  const [rows, setRows] = useState<Report[]>([]);
  const [bad, setBad] = useState<{ driverId: string; dismissed: number }[]>([]);
  const [show, setShow] = useState('ACTIVE');
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try { const [r, b] = await Promise.all([api.get<Report[]>('/admin/road-reports?days=14'), api.get<any[]>('/admin/road-reports/false-reporters')]); setRows(r); setBad(b); setErr(''); } catch (e) { setErr(say(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { setErr(say(e)); } };
  const list = rows.filter((r) => (show === 'ACTIVE' ? r.status === 'ACTIVE' : show === 'HIDDEN' ? r.status === 'DISMISSED' : r.status === 'EXPIRED'));
  return (
    <div className="space-y-4">
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{err}</p>}
      <StatusTabs value={show} onChange={setShow} tabs={[{ key: 'ACTIVE', label: 'Active', count: rows.filter((r) => r.status === 'ACTIVE').length }, { key: 'HIDDEN', label: 'Dismissed' }, { key: 'EXPIRED', label: 'Expired' }]} />
      {bad.length > 0 && (
        <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <p className="font-bold">Drivers whose reports are often rejected (30 days)</p>
          <ul className="mt-1 text-xs">{bad.map((b) => <li key={b.driverId}>Driver {b.driverId.slice(0, 8)}: {b.dismissed} dismissed</li>)}</ul>
        </div>
      )}
      {list.length === 0 ? <EmptyState title="No reports here" hint="Reports made by drivers appear in this list." /> : (
        <ul className="divide-y divide-slate-100 rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900">{r.kind.replace(/_/g, ' ')} <span className={`ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${r.verification === 'CONFIRMED' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{r.verification.toLowerCase()}</span></p>
                <p className="text-xs text-slate-500">{when(r.createdAt)} · expires {when(r.expiresAt)} · {r.confirms} confirm, {r.gone} gone, {r.wrong} wrong · {r.lat.toFixed(4)}, {r.lng.toFixed(4)}{r.dismissReason ? ` · ${r.dismissReason}` : ''}</p>
              </div>
              {r.status === 'ACTIVE' ? (
                <div className="flex gap-2">
                  <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold" onClick={() => { const m = prompt('Keep it on the map for how many more minutes?', '60'); if (m) void act(() => api.post(`/admin/road-reports/${r.id}/expiry`, { minutes: Number(m) })); }}>Edit expiry</button>
                  <button className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white" onClick={() => act(() => api.post(`/admin/road-reports/${r.id}/dismiss`, {}))}>Dismiss</button>
                </div>
              ) : (
                <button className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white" onClick={() => act(() => api.post(`/admin/road-reports/${r.id}/confirm`, {}))}>Restore</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlacesTab() {
  const [rows, setRows] = useState<Place[]>([]);
  const [status, setStatus] = useState('PENDING');
  const [err, setErr] = useState('');
  const [f, setF] = useState({ name: '', category: 'PICKUP_POINT', lat: '', lng: '', instructions: '' });
  const load = useCallback(async () => { try { setRows(await api.get<Place[]>(`/admin/maps/places?status=${status}`)); setErr(''); } catch (e) { setErr(say(e)); } }, [status]);
  useEffect(() => { void load(); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { setErr(say(e)); } };
  return (
    <div className="space-y-4">
      {err && <p className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-700">{err}</p>}
      <StatusTabs value={status} onChange={setStatus} tabs={[{ key: 'PENDING', label: 'To review' }, { key: 'APPROVED', label: 'Approved' }, { key: 'REJECTED', label: 'Rejected' }]} />
      <section className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <h2 className="mb-2 text-sm font-black text-slate-900">Add a landmark or pickup point</h2>
        <div className="grid gap-2 md:grid-cols-6">
          <input className={`${field} md:col-span-2`} placeholder="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <select className={field} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ').toLowerCase()}</option>)}</select>
          <input className={field} placeholder="Latitude (-1.95…)" value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} />
          <input className={field} placeholder="Longitude (30.06…)" value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} />
          <button className="rounded-lg bg-[#00A082] px-3 py-2 text-sm font-bold text-white" onClick={() => act(async () => { await api.post('/admin/maps/places', { ...f, lat: Number(f.lat), lng: Number(f.lng) }); setF({ ...f, name: '', lat: '', lng: '', instructions: '' }); })}>Add</button>
          <input className={`${field} md:col-span-6`} placeholder="Pickup instructions (optional), for example: wait at the blue gate" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} />
        </div>
      </section>
      {rows.length === 0 ? <EmptyState title="Nothing here" hint="Drivers can suggest pickup points and landmarks from the report button." /> : (
        <ul className="divide-y divide-slate-100 rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
          {rows.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-900">{p.name} <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{p.category.replace(/_/g, ' ').toLowerCase()}</span></p>
                <p className="text-xs text-slate-500">{p.lat.toFixed(5)}, {p.lng.toFixed(5)} · by {p.createdByRole.toLowerCase()} · {when(p.createdAt)}{p.instructions ? ` · ${p.instructions}` : ''}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=19/${p.lat}/${p.lng}`}>View on map</a>
                {p.status !== 'APPROVED' && <button className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white" onClick={() => act(() => api.post(`/admin/maps/places/${p.id}/approve`, {}))}>Approve</button>}
                {p.status === 'PENDING' && <button className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white" onClick={() => act(() => api.post(`/admin/maps/places/${p.id}/reject`, {}))}>Reject</button>}
                <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold" onClick={() => { const n = prompt('New name', p.name); if (n) void act(() => api.patch(`/admin/maps/places/${p.id}`, { name: n })); }}>Rename</button>
                <button className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-red-700" onClick={() => { if (confirm('Delete this place for good?')) void act(() => api.delete(`/admin/maps/places/${p.id}`)); }}>Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-slate-500">Approved places reach the driver map within about 5 minutes. Merchant pins are verified in the Merchants page.</p>
    </div>
  );
}

export default function ZanaMapsAdminPage() {
  const [tab, setTab] = useState('health');
  return (
    <div className="p-4 md:p-6">
      <PageHeader eyebrow="Zana Maps" title="Maps, traffic and places" desc="How the map system is doing, road reports from drivers, and Zana's own landmarks and pickup points." />
      <StatusTabs value={tab} onChange={setTab} tabs={[{ key: 'health', label: 'System health' }, { key: 'incidents', label: 'Road reports' }, { key: 'places', label: 'Places' }]} />
      <div className="mt-4">{tab === 'health' ? <HealthTab /> : tab === 'incidents' ? <IncidentsTab /> : <PlacesTab />}</div>
    </div>
  );
}
