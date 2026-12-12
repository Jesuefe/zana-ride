'use client';
import { useEffect, useState } from 'react';
import { api } from './api/client';

type Cfg = { enabled: boolean; percent: number };
let cached: Cfg | null = null;
let inflight: Promise<Cfg> | null = null;

function load(): Promise<Cfg> {
  if (cached) return Promise.resolve(cached);
  inflight ??= api.get<Cfg>('/wallet/service-charge').then((c) => (cached = c)).catch(() => ({ enabled: false, percent: 0 })).finally(() => { inflight = null; });
  return inflight;
}

/** The wallet service charge added to wallet purchases. `chargeFor` is 0 while the charge is switched off. */
export function useServiceCharge() {
  const [cfg, setCfg] = useState<Cfg>(cached ?? { enabled: false, percent: 0 });
  useEffect(() => { let live = true; load().then((c) => { if (live) setCfg(c); }); return () => { live = false; }; }, []);
  const chargeFor = (amount: number) => (cfg.enabled && amount > 0 ? Math.round((amount * cfg.percent) / 100) : 0);
  return { ...cfg, chargeFor };
}
