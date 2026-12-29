import { api } from './client';

export type TipJobStatus = {
  enabled: boolean;
  eligible: boolean;
  tipped: boolean;
  pending?: boolean;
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
