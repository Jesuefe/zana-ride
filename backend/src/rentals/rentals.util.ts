export const DAY_MS = 24 * 60 * 60 * 1000;

/** The rules of a rental, in one place so the app, the shop and the tests agree. */
export const RENTAL = {
  ANSWER_MINUTES: 120, // the shop has this long to accept or decline a request
  PAY_MINUTES: 60, // after the shop accepts, the customer has this long to pay the deposit
  DEPOSIT_PCT: 30, // refundable security deposit, as a share of the rental price
  COMMISSION_PCT: 15, // Zana's share of the rental price (same rate as the rest of the platform)
  LATE_CANCEL_HOURS: 24, // cancelling later than this before pick-up costs one day's rent
  MAX_DAYS: 30,
  MAX_OPEN_REQUESTS: 3, // a customer can wait on at most this many unanswered requests
} as const;

/** Statuses that keep a car busy: nobody else can book these dates. */
export const BLOCKING_STATUSES = ['ACCEPTED', 'DEPOSIT_PAID', 'ACTIVE', 'DISPUTED'] as const;

export function rentalDays(start: Date, end: Date): number {
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY_MS));
}

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export function quote(
  car: { pricePerDay: number; driverPerDay: number | null },
  start: Date,
  end: Date,
  withDriver: boolean,
) {
  const days = rentalDays(start, end);
  const driverPerDay = withDriver ? Math.max(0, car.driverPerDay ?? 0) : 0;
  const rentalPrice = (car.pricePerDay + driverPerDay) * days;
  return {
    days,
    driverPerDay,
    rentalPrice,
    depositAmount: Math.round((rentalPrice * RENTAL.DEPOSIT_PCT) / 100),
    commissionAmount: Math.round((rentalPrice * RENTAL.COMMISSION_PCT) / 100),
  };
}

/** What the rider pays in the app: the rental price plus the refundable security deposit. */
export function totalDue(b: { rentalPrice: number; depositAmount: number }) {
  return b.rentalPrice + b.depositAmount;
}

/**
 * What happens to the money when the customer cancels after paying (before the keys are handed over).
 * Free until 24 h before pick-up; after that the shop keeps one day's rent (never more than the rental price).
 * Zana's commission is taken from that day's rent; everything else goes back to the rider's mobile money.
 */
export function cancelSettlement(input: { rentalPrice: number; depositAmount: number; pricePerDay: number; startAt: Date; now?: Date }) {
  const now = input.now ?? new Date();
  const hoursToStart = (input.startAt.getTime() - now.getTime()) / 3_600_000;
  const fee = hoursToStart >= RENTAL.LATE_CANCEL_HOURS ? 0 : Math.min(input.rentalPrice, Math.max(0, input.pricePerDay));
  const commission = Math.round((fee * RENTAL.COMMISSION_PCT) / 100);
  return { refund: input.rentalPrice + input.depositAmount - fee, toShop: fee, shopNet: fee - commission, commission };
}

/** Admin ruling on a disputed deposit: what goes back to the customer, the rest goes to the shop. */
export function resolveSplit(depositAmount: number, refundToCustomer: number) {
  if (!Number.isInteger(refundToCustomer) || refundToCustomer < 0 || refundToCustomer > depositAmount) return null;
  return { refund: refundToCustomer, toShop: depositAmount - refundToCustomer };
}

export function parseRange(startRaw: unknown, endRaw: unknown, now = new Date()): { start: Date; end: Date } | null {
  const start = new Date(String(startRaw ?? ''));
  const end = new Date(String(endRaw ?? ''));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (end <= start) return null;
  if (start.getTime() < now.getTime() - 5 * 60_000) return null;
  if (rentalDays(start, end) > RENTAL.MAX_DAYS) return null;
  return { start, end };
}
