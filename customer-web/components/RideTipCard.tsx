'use client';

import { useCallback, useEffect, useState } from 'react';
import { Heart } from 'lucide-react';
import { useLang } from '../lib/LangContext';
import { cancelTipPlan, fetchTipJob, type TipJobStatus } from '../lib/api/tips';
import TipPanel from './TipPanel';

// Shown while the ride is on. The rider picks a tip now and it is paid from the
// wallet when the ride ends, so there is nothing to do at drop-off.
export default function RideTipCard({ tripId, driverName }: { tripId: string; driverName: string }) {
  const { t } = useLang();
  const [status, setStatus] = useState<TipJobStatus | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => { fetchTipJob({ tripId }).then(setStatus).catch(() => setStatus(null)); }, [tripId]);
  useEffect(() => { load(); }, [load]);

  if (!status?.enabled || !status.plannable) return null;
  const fmt = (n: number) => `RWF ${n.toLocaleString('en-US')}`;

  return (
    <div className="mt-3 rounded-2xl border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Heart size={18} className="text-zana-primary" />
          <p className="text-sm font-bold text-gray-900">{t('Tip')} {driverName}?</p>
        </div>
        {status.planned ? (
          <button onClick={() => { cancelTipPlan({ tripId }).finally(() => { setOpen(false); load(); }); }} className="text-xs font-semibold text-gray-400">{t('Remove')}</button>
        ) : !open ? (
          <button onClick={() => setOpen(true)} className="rounded-full bg-zana-primary-light px-3 py-1 text-xs font-bold text-zana-primary">{t('Choose tip')}</button>
        ) : null}
      </div>
      {status.planned && !open && (
        <p className="mt-2 text-xs text-gray-500">{fmt(status.planned)} · {t("We'll deliver your tip after the ride")}
          <button onClick={() => setOpen(true)} className="ml-2 font-bold text-zana-primary">{t('Change')}</button></p>
      )}
      {open && (
        <div className="mt-3">
          <TipPanel plan job={{ tripId }} status={status} driverName={driverName} onFinished={() => { setOpen(false); load(); }} />
        </div>
      )}
    </div>
  );
}
