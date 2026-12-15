'use client';
import { LevelPill, StatusPill } from './IncidentDetail';
import { SosAlert, fmtDuration, fullName, kigali, shortId } from './types';

export default function IncidentTable({ rows, now, onOpen }: { rows: SosAlert[]; now: number; onOpen: (a: SosAlert) => void }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[820px] text-left text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-slate-500"><th className="px-4 py-3">Incident</th><th className="px-4 py-3">Reporter</th><th className="px-4 py-3">Trip</th><th className="px-4 py-3">Triggered (Kigali)</th><th className="px-4 py-3">Age</th><th className="px-4 py-3">Officer</th><th className="px-4 py-3">Status</th></tr></thead>
        <tbody>{rows.map(a => (
          <tr key={a.id} onClick={() => onOpen(a)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${a.status === 'ACTIVE' ? 'bg-red-50/60' : ''}`}>
            <td className="px-4 py-3 font-mono text-xs font-bold">{shortId(a.id)}<span className="ml-2 font-sans text-[10px] font-semibold text-slate-500">{a.role === 'DRIVER' ? 'Driver' : 'Passenger'}</span></td>
            <td className="px-4 py-3"><p className="font-semibold text-slate-900">{fullName(a.customer)}</p><p className="text-xs text-slate-500">{a.customer.phone}</p></td>
            <td className="max-w-[220px] truncate px-4 py-3 text-xs text-slate-600">{a.trip ? `${a.trip.pickupAddress} → ${a.trip.destinationAddress}` : '—'}</td>
            <td className="px-4 py-3 text-xs">{kigali(a.createdAt)}</td>
            <td className="px-4 py-3 font-mono text-xs">{a.status === 'RESOLVED' ? '—' : fmtDuration(Math.max(0, Math.floor((now - new Date(a.createdAt).getTime()) / 1000)))}</td>
            <td className="px-4 py-3 text-xs">{a.assignee ? fullName(a.assignee) : <span className="font-semibold text-orange-600">Unassigned</span>}</td>
            <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-1"><StatusPill status={a.status} /><LevelPill level={a.level} /></div></td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}
