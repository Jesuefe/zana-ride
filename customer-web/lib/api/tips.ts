import { api } from './client';

export type TipJobStatus = {
  enabled: boolean;
  eligible: boolean;
  tipped: boolean;
  pending?: boolean;
  plannable?: boolean;
  planned?: number;
  fare?: number;
  amount?: number;
  presets: number[];
  min: number;
  max: number;
};

export function fetchTipJob(job: { tripId?: string; deliveryId?: string }) {
  const q = job.tripId ? `tripId=${encodeURIComponent(job.tripId)}` : `deliveryId=${encodeURIComponent(job.deliveryId ?? '')}`;
  return api.get<TipJobStatus>(`/tips/job?${q}`);
}

export function sendTip(body: {
  tripId?: string; deliveryId?: string; amount: number; method: 'WALLET' | 'MOBILE_MONEY';
  anonymous?: boolean; phone?: string; otp?: { pinId: string; pin: string };
}) {
  return api.post<{ status: string; tipId?: string; ref?: string; otpRequired?: boolean; pinId?: string }>('/tips', body);
}

export function checkTip(tipId: string) {
  return api.get<{ status: 'completed' | 'failed' | 'pending' }>(`/tips/${tipId}/status`);
}

export function cancelTipPlan(job: { tripId?: string; deliveryId?: string }) {
  const q = job.tripId ? `tripId=${encodeURIComponent(job.tripId)}` : `deliveryId=${encodeURIComponent(job.deliveryId ?? '')}`;
  return api.delete<{ status: string }>(`/tips/plan?${q}`);
}

// Quick amounts: 5%, 10% and 15% of the fare, rounded to the nearest RWF 100 and never below the minimum.
// Short fares would give tiny or repeated amounts, so those are topped up from the fixed presets.
export function tipChoices(fare: number | undefined, presets: number[], min: number): { amount: number; pct?: number }[] {
  const out: { amount: number; pct?: number }[] = [];
  if (fare && fare > 0) {
    for (const pct of [5, 10, 15]) {
      const amount = Math.max(min, Math.round((fare * pct) / 100 / 100) * 100);
      if (!out.some(o => o.amount === amount)) out.push({ amount, pct });
    }
  }
  for (const p of presets) { if (out.length >= 3) break; if (!out.some(o => o.amount === p)) out.push({ amount: p }); }
  return out.slice(0, 3).sort((a, b) => a.amount - b.amount);
}
