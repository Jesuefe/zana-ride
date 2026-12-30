/** Pure helpers for airport rides, kept apart from the database so they are easy to test. */

export const AIRPORT = {
  // A driver who takes an airport ride is busy from an hour before pick-up until two hours after.
  BLOCK_BEFORE_MIN: 60,
  BLOCK_AFTER_MIN: 120,
  // Rides must be booked at least this long ahead, so a driver has time to answer and the rider time to pay.
  MIN_LEAD_MIN: 120,
  // Reminders to rider and driver, in hours before pick-up.
  REMINDER_HOURS: [24, 6, 2, 0.5],
  // Cancelling later than the free window costs this share of the price, paid to the driver.
  LATE_CANCEL_PCT: 30,
} as const;

export const TERMINAL = ['CANCELLED', 'NO_DRIVER', 'EXPIRED', 'COMPLETED'] as const;

export function blockWindow(startAt: Date) {
  return {
    from: new Date(startAt.getTime() - AIRPORT.BLOCK_BEFORE_MIN * 60_000),
    to: new Date(startAt.getTime() + AIRPORT.BLOCK_AFTER_MIN * 60_000),
  };
}

/** True when two pick-up times are close enough that one driver cannot do both. */
export function clashes(a: Date, b: Date) {
  const span = (AIRPORT.BLOCK_BEFORE_MIN + AIRPORT.BLOCK_AFTER_MIN) * 60_000;
  return Math.abs(a.getTime() - b.getTime()) < span;
}

/** What the driver earns and what Zana keeps. */
export function split(price: number, commissionPct: number) {
  const commission = Math.round((price * commissionPct) / 100);
  return { commission, driver: price - commission };
}

/** Refund rules for a rider who cancels a paid ride. */
export function cancelRefund(price: number, startAt: Date, now: Date, freeCancelHrs: number) {
  const hoursLeft = (startAt.getTime() - now.getTime()) / 3_600_000;
  if (hoursLeft >= freeCancelHrs) return { refund: price, toDriver: 0, free: true };
  const toDriver = Math.round((price * AIRPORT.LATE_CANCEL_PCT) / 100);
  return { refund: price - toDriver, toDriver, free: false };
}

/**
 * Which reminder to send now. Returns the smallest reminder window we are already inside and every
 * window passed so far, so a ride booked 5 hours ahead gets the 2 hour reminder later, not three at once.
 */
export function dueReminder(startAt: Date, now: Date, sent: string) {
  const done = new Set(sent.split(',').filter(Boolean));
  const hoursLeft = (startAt.getTime() - now.getTime()) / 3_600_000;
  if (hoursLeft <= 0) return null;
  const passed = AIRPORT.REMINDER_HOURS.filter(h => hoursLeft <= h);
  if (!passed.length) return null;
  const pending = passed.filter(h => !done.has(String(h)));
  if (!pending.length) return null;
  const send = Math.min(...passed);
  return { send, mark: passed.map(String) };
}

export function reminderText(hours: number, role: 'rider' | 'driver', when: string, place: string) {
  const label = hours >= 24 ? 'tomorrow' : hours >= 6 ? 'in about 6 hours' : hours >= 2 ? 'in about 2 hours' : 'in 30 minutes';
  if (role === 'driver') {
    return hours === 2
      ? { title: 'Still on for your airport ride?', body: `Pick-up ${when} at ${place}. Open the Appointments tab and tap "Yes, I am on", or cancel now so we can find another driver.` }
      : { title: `Airport ride ${label}`, body: `Pick-up ${when} at ${place}.` };
  }
  return { title: `Airport ride ${label}`, body: `Your driver picks you up ${when} at ${place}.` };
}

const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** A calendar file the rider can open in any calendar app. */
export function buildIcs(b: { id: string; startAt: Date; direction: string; pickupAddress: string; dropoffAddress: string; driverName?: string | null; plate?: string | null; riderName?: string | null; forDriver?: boolean }) {
  const end = new Date(b.startAt.getTime() + 60 * 60_000);
  const title = b.forDriver
    ? (b.direction === 'TO_AIRPORT' ? 'Zana airport pick-up' : 'Zana airport drop-off') + (b.riderName ? ` - ${b.riderName}` : '')
    : (b.direction === 'TO_AIRPORT' ? 'Zana ride to the airport' : 'Zana ride from the airport');
  const desc = [`From: ${b.pickupAddress}`, `To: ${b.dropoffAddress}`, b.forDriver ? (b.riderName ? `Rider: ${b.riderName}` : '') : (b.driverName ? `Driver: ${b.driverName}${b.plate ? ' (' + b.plate + ')' : ''}` : '')].filter(Boolean).join('\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Zana//Airport rides//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:airport-${b.id}@zanaride.rw`,
    `DTSTAMP:${icsDate(new Date())}`,
    `DTSTART:${icsDate(b.startAt)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(desc)}`,
    `LOCATION:${icsText(b.pickupAddress)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Airport ride in 2 hours', 'END:VALARM',
    'BEGIN:VALARM', 'TRIGGER:-PT30M', 'ACTION:DISPLAY', 'DESCRIPTION:Airport ride in 30 minutes', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}
