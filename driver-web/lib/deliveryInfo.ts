// Small helpers so the driver always sees the same, plain delivery facts.

const WEIGHT_LABELS: Record<string, string> = {
  UNDER_1KG: 'Under 1 kg',
  KG_1_TO_5: '1–5 kg',
  KG_5_TO_10: '5–10 kg',
  KG_10_TO_20: '10–20 kg',
  OVER_20KG: 'Over 20 kg',
};

export function weightLabel(weight?: string | null): string | null {
  if (!weight) return null;
  return WEIGHT_LABELS[weight] ?? null;
}

// Cash jobs: the customer pays the rider in cash. After a promo the amount
// handed over is the discounted one (matches what the backend settles).
export function cashDue(d: { paymentMethod?: string | null; fee?: number | null; promoDiscount?: number | null }): number | null {
  if (d.paymentMethod !== 'CASH') return null;
  return Math.max(0, Math.round((d.fee ?? 0) - (d.promoDiscount ?? 0)));
}

export function formatDistanceShort(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}
