'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, CloudRain, Music, Plus, RefreshCw, Sun, Trash2, Zap } from 'lucide-react';
import AdminShell from '../../../components/AdminShell';
import { api } from '../../../lib/api/client';

type Settings = { enabled: boolean; demandEnabled: boolean; maxMultiplier: number; bikeMaxMultiplier: number; weatherAutoRain: boolean; rainMultiplier: number } | null;
type Weather = { raining: boolean; precipitationMm: number; description: string; temperatureC: number | null; checkedAt: string } | null;
type Rule = {
  id: string; name: string; reason: string; city: string | null; zoneId: string | null; serviceTypes: string[];
  multiplier: number; daysOfWeek: number[]; startMinute: number | null; endMinute: number | null;
  lastWeekOfMonthOnly: boolean; startsAt: string | null; endsAt: string | null; active: boolean; liveNow: boolean;
};
type ZoneRow = { id: string; name: string; city: string; weather: Weather; types: { serviceType: string; searching: number; drivers: number; demandMultiplier: number; liveMultiplier: number; reason: string | null }[] };
type Overview = { settings: Settings; rules: Rule[]; zones: ZoneRow[]; allZones: { id: string; name: string; level: string; city: string; parentZoneId: string | null }[]; weatherError: string | null };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REASONS = ['RUSH_HOUR', 'NIGHT', 'RAIN', 'EVENT', 'UMUGANDA', 'HOLIDAY', 'MANUAL'];
const reasonLabel = (r: string) => ({ RUSH_HOUR: 'Rush hour', NIGHT: 'Night', RAIN: 'Rain', EVENT: 'Event', UMUGANDA: 'Umuganda', HOLIDAY: 'Holiday', MANUAL: 'Manual' } as Record<string, string>)[r] ?? r;
const typeLabel = (t: string) => (t === 'BIKE' ? 'Moto' : t === 'ECONOMY' ? 'Car' : t === 'COMFORT' ? 'Comfort' : 'All');
const hhmm = (m: number | null) => (m == null ? '' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
const toMin = (v: string) => { if (!v) return null; const [h, m] = v.split(':').map(Number); return h * 60 + m; };
const when = (v: string) => new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Kigali' });

function schedule(r: Rule) {
  const parts: string[] = [];
  if (r.startsAt || r.endsAt) parts.push(`${r.startsAt ? when(r.startsAt) : 'now'} to ${r.endsAt ? when(r.endsAt) : 'until switched off'}`);
  if (r.startMinute != null) parts.push(`${hhmm(r.startMinute)}–${hhmm(r.endMinute)}`);
  parts.push(r.daysOfWeek.length ? r.daysOfWeek.map((d) => DAYS[d]).join(', ') : 'every day');
  if (r.lastWeekOfMonthOnly) parts.push('last week of the month');
  return parts.join(', ');
}

const emptyForm = { name: '', reason: 'EVENT', zoneId: '', city: '', serviceTypes: ['ALL'], multiplier: '1.3', days: [] as number[], start: '', end: '', startsAt: '', endsAt: '', lastWeek: false };

export default function SurgePage() {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [quick, setQuick] = useState({ zoneId: '', hours: '2' });
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData(await api.get<Overview>('/surge/admin')); }
    catch (e: any) { setError(e?.message || 'Could not load surge settings.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); const id = setInterval(() => void load(), 60_000); return () => clearInterval(id); }, [load]);

  const zoneName = useMemo(() => {
    const m = new Map<string, string>();
    data?.allZones.forEach((z) => m.set(z.id, z.level === 'MINI' ? z.name : `${z.name} (main)`));
    return (id: string | null) => (id ? m.get(id) ?? 'Unknown zone' : null);
  }, [data]);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true); setError(''); setNotice('');
    try { await fn(); setNotice(ok); await load(); }
    catch (e: any) { setError(e?.message || 'That change was not saved.'); }
    finally { setBusy(false); }
  }

  const settings = data?.settings;
  const quickSurge = (reason: 'RAIN' | 'EVENT') => run(
    () => api.post('/surge/admin/quick', { reason, zoneId: quick.zoneId || null, hours: Number(quick.hours) }),
    `${reason === 'RAIN' ? 'Rain' : 'Event'} surge is on for ${quick.hours} h ${quick.zoneId ? 'in ' + zoneName(quick.zoneId) : 'in all zones'}.`,
  );

  const saveRule = () => run(async () => {
    await api.post('/surge/admin/rules', {
      name: form.name, reason: form.reason, zoneId: form.zoneId || null, city: form.city || null,
      serviceTypes: form.serviceTypes, multiplier: Number(form.multiplier), daysOfWeek: form.days,
      startMinute: toMin(form.start), endMinute: toMin(form.end), lastWeekOfMonthOnly: form.lastWeek,
      startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : null,
      endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
    });
    setForm(emptyForm); setShowForm(false);
  }, 'Surge rule added.');

  return (
    <AdminShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-black">Surge pricing</h1>
            <p className="mt-1 max-w-2xl text-sm text-gray-500">
              Fares rise by the highest rule or demand level that applies at the pickup point, never stacked, and never above the cap.
              Times are Kigali time. Passengers see the reason before they book, and the price they confirm is locked for 3 minutes.
            </p>
          </div>
          <button onClick={() => void load()} className="flex items-center gap-2 self-start rounded-lg border bg-white px-3 py-2 text-sm font-semibold"><RefreshCw size={15} /> Refresh</button>
        </div>

        {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

        {loading && !data ? <p className="text-sm text-gray-500">Loading…</p> : data && (
          <>
            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border bg-white p-5">
                <h2 className="font-black">Controls</h2>
                <div className="mt-4 space-y-3 text-sm">
                  <label className="flex items-center justify-between gap-3">
                    <span><span className="font-semibold">Surge pricing</span><span className="block text-xs text-gray-500">Turn off to charge the normal rate card everywhere.</span></span>
                    <input type="checkbox" className="h-5 w-5 accent-[#00A082]" checked={!!settings?.enabled} disabled={busy} onChange={(e) => run(() => api.patch('/surge/admin/settings', { enabled: e.target.checked }), e.target.checked ? 'Surge pricing is on.' : 'Surge pricing is off.')} />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span><span className="font-semibold">Live demand surge</span><span className="block text-xs text-gray-500">Raises fares in a zone when requests outnumber online drivers. Moves one step per minute, up to ×1.5.</span></span>
                    <input type="checkbox" className="h-5 w-5 accent-[#00A082]" checked={!!settings?.demandEnabled} disabled={busy} onChange={(e) => run(() => api.patch('/surge/admin/settings', { demandEnabled: e.target.checked }), 'Demand surge updated.')} />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span><span className="font-semibold">Automatic rain surge</span><span className="block text-xs text-gray-500">Live weather is checked for every zone every 10 minutes. When it rains, the rain multiplier switches on in that zone and turns off 40 minutes after it dries.</span></span>
                    <input type="checkbox" className="h-5 w-5 accent-[#00A082]" checked={!!settings?.weatherAutoRain} disabled={busy} onChange={(e) => run(() => api.patch('/surge/admin/settings', { weatherAutoRain: e.target.checked }), e.target.checked ? 'Automatic rain surge is on.' : 'Automatic rain surge is off.')} />
                  </label>
                  <div className="grid grid-cols-3 gap-3">
                    {(['bikeMaxMultiplier', 'maxMultiplier', 'rainMultiplier'] as const).map((key) => (
                      <label key={key} className="block">
                        <span className="text-xs font-semibold text-gray-600">{key === 'bikeMaxMultiplier' ? 'Moto cap' : key === 'maxMultiplier' ? 'Car cap' : 'Rain multiplier'}</span>
                        <input type="number" min={1} max={3} step={0.05} defaultValue={settings?.[key] ?? 1.5} disabled={busy}
                          onBlur={(e) => { const v = Number(e.target.value); if (v && v !== settings?.[key]) void run(() => api.patch('/surge/admin/settings', { [key]: v }), 'Cap saved.'); }}
                          className="mt-1 w-full rounded-lg border px-3 py-2" />
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5">
                <h2 className="font-black">Quick surge</h2>
                <p className="mt-1 text-xs text-gray-500">Rain is detected automatically. Use these when you know better than the weather feed, or for events. They switch themselves off after the time you pick.</p>
                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <label className="col-span-2 block sm:col-span-1">
                    <span className="text-xs font-semibold text-gray-600">Zone</span>
                    <select value={quick.zoneId} onChange={(e) => setQuick({ ...quick, zoneId: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">
                      <option value="">All zones</option>
                      {data.allZones.filter((z) => z.level === 'MAIN').map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                      {data.allZones.filter((z) => z.level === 'MINI').map((z) => <option key={z.id} value={z.id}>· {z.name}</option>)}
                    </select>
                  </label>
                  <label className="col-span-2 block sm:col-span-1">
                    <span className="text-xs font-semibold text-gray-600">For</span>
                    <select value={quick.hours} onChange={(e) => setQuick({ ...quick, hours: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">
                      {['1', '2', '3', '4', '6'].map((h) => <option key={h} value={h}>{h} hour{h === '1' ? '' : 's'}</option>)}
                    </select>
                  </label>
                  <button disabled={busy} onClick={() => quickSurge('RAIN')} className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-3 py-3 font-bold text-white disabled:opacity-50"><CloudRain size={16} /> Rain ×1.3</button>
                  <button disabled={busy} onClick={() => quickSurge('EVENT')} className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-3 py-3 font-bold text-white disabled:opacity-50"><Music size={16} /> Event ×1.4</button>
                </div>
                <p className="mt-3 text-xs text-gray-500">Event exits worth planning: BK Arena and Amahoro Stadium (Remera), Kigali Convention Centre (Kimihurura), Camp Kigali.</p>
              </div>
            </section>

            <section className="rounded-2xl border bg-white">
              <div className="flex items-center justify-between border-b px-5 py-4">
                <h2 className="font-black">Rules</h2>
                <button onClick={() => setShowForm((v) => !v)} className="flex items-center gap-1 rounded-lg bg-[#00A082] px-3 py-2 text-sm font-bold text-white"><Plus size={15} /> {showForm ? 'Close' : 'Add rule'}</button>
              </div>
              {showForm && (
                <div className="grid gap-3 border-b bg-gray-50 p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block sm:col-span-2"><span className="text-xs font-semibold text-gray-600">Name</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. APR FC match at Amahoro" className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Reason</span><select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">{REASONS.map((r) => <option key={r} value={r}>{reasonLabel(r)}</option>)}</select></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Multiplier</span><input type="number" min={1} max={3} step={0.05} value={form.multiplier} onChange={(e) => setForm({ ...form, multiplier: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block sm:col-span-2"><span className="text-xs font-semibold text-gray-600">Zone</span><select value={form.zoneId} onChange={(e) => setForm({ ...form, zoneId: e.target.value })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2"><option value="">All zones</option>{data.allZones.map((z) => <option key={z.id} value={z.id}>{z.level === 'MINI' ? '· ' : ''}{z.name}</option>)}</select></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Vehicle</span><select value={form.serviceTypes[0]} onChange={(e) => setForm({ ...form, serviceTypes: [e.target.value] })} className="mt-1 w-full rounded-lg border bg-white px-3 py-2">{['ALL', 'BIKE', 'ECONOMY', 'COMFORT'].map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">City (optional)</span><input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="Kigali" className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Daily from</span><input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Daily until</span><input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Starts (one-off)</span><input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <label className="block"><span className="text-xs font-semibold text-gray-600">Ends (one-off)</span><input type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className="mt-1 w-full rounded-lg border px-3 py-2" /></label>
                  <fieldset className="sm:col-span-2 lg:col-span-3">
                    <legend className="text-xs font-semibold text-gray-600">Days (none = every day)</legend>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {DAYS.map((d, i) => (
                        <label key={d} className={`cursor-pointer rounded-lg border px-3 py-1.5 ${form.days.includes(i) ? 'border-[#00A082] bg-[#00A082] text-white' : 'bg-white'}`}>
                          <input type="checkbox" className="sr-only" checked={form.days.includes(i)} onChange={() => setForm({ ...form, days: form.days.includes(i) ? form.days.filter((x) => x !== i) : [...form.days, i] })} />{d}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label className="flex items-center gap-2 self-end"><input type="checkbox" checked={form.lastWeek} onChange={(e) => setForm({ ...form, lastWeek: e.target.checked })} /> Last week of month only</label>
                  <div className="sm:col-span-2 lg:col-span-4"><button disabled={busy || !form.name.trim()} onClick={saveRule} className="rounded-lg bg-[#00A082] px-4 py-2 font-bold text-white disabled:opacity-50">Save rule</button></div>
                </div>
              )}
              {!data.rules.length ? <p className="p-5 text-sm text-gray-500">No rules yet.</p> : (
                <ul className="divide-y">
                  {data.rules.map((r) => (
                    <li key={r.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {r.name}
                          {r.active && r.liveNow && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800"><Zap size={11} /> Live now</span>}
                          {!r.active && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-600">Off</span>}
                        </p>
                        <p className="mt-0.5 text-xs text-gray-500">
                          ×{r.multiplier} · {reasonLabel(r.reason)} · {zoneName(r.zoneId) ?? r.city ?? 'All zones'} · {r.serviceTypes.map(typeLabel).join(', ')} · {schedule(r)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <button disabled={busy} onClick={() => run(() => api.patch(`/surge/admin/rules/${r.id}`, { active: !r.active }), r.active ? 'Rule switched off.' : 'Rule switched on.')} className="rounded-lg border px-3 py-1.5 text-sm font-semibold">{r.active ? 'Switch off' : 'Switch on'}</button>
                        <button disabled={busy} aria-label={`Delete ${r.name}`} onClick={() => { if (confirm(`Delete "${r.name}"?`)) void run(() => api.delete(`/surge/admin/rules/${r.id}`), 'Rule deleted.'); }} className="rounded-lg border p-2 text-rose-600"><Trash2 size={15} /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border bg-white">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-5 py-4">
                <h2 className="font-black">Zones right now</h2>
                <p className="text-xs text-gray-500">{data.weatherError ? `Weather check failed: ${data.weatherError}` : 'Weather from Open-Meteo, refreshed every 10 minutes.'}</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 text-left text-xs text-gray-500">
                    <tr><th className="px-5 py-2 font-semibold">Zone</th><th className="px-3 py-2 font-semibold">Weather</th>{['Moto', 'Car', 'Comfort'].map((t) => <th key={t} className="px-3 py-2 font-semibold">{t}: requests / drivers / fare</th>)}</tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.zones.map((z) => (
                      <tr key={z.id}>
                        <td className="px-5 py-3 font-semibold">{z.name}</td>
                        <td className="px-3 py-3">
                          {z.weather ? (
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${z.weather.raining ? 'bg-sky-100 text-sky-800' : 'bg-gray-100 text-gray-700'}`}>
                              {z.weather.raining ? <CloudRain size={13} /> : /clear/i.test(z.weather.description) ? <Sun size={13} /> : <Cloud size={13} />}
                              {z.weather.description}{z.weather.raining ? ` · ${z.weather.precipitationMm} mm` : ''}{z.weather.temperatureC != null ? ` · ${Math.round(z.weather.temperatureC)}°C` : ''}
                            </span>
                          ) : <span className="text-xs text-gray-400">Checking…</span>}
                        </td>
                        {z.types.map((t) => (
                          <td key={t.serviceType} className="px-3 py-3">
                            <span className="text-gray-700">{t.searching} / {t.drivers}</span>
                            <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-bold ${t.liveMultiplier > 1 ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`}>×{t.liveMultiplier}</span>
                            {t.reason && <span className="ml-1 text-xs text-gray-500">{t.reason}</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </AdminShell>
  );
}
