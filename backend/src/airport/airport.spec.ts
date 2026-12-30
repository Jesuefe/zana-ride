import { AIRPORT, blockWindow, buildIcs, cancelRefund, clashes, dueReminder, split } from './airport.util';

const at = (s: string) => new Date(s);

describe('airport rides', () => {
  it('a driver cannot take two rides within the busy window', () => {
    expect(clashes(at('2027-01-07T04:30:00Z'), at('2027-01-07T06:00:00Z'))).toBe(true);
    expect(clashes(at('2027-01-07T04:30:00Z'), at('2027-01-07T07:31:00Z'))).toBe(false);
    expect(clashes(at('2027-01-07T04:30:00Z'), at('2027-01-07T01:31:00Z'))).toBe(true);
    expect(clashes(at('2027-01-07T04:30:00Z'), at('2027-01-07T01:29:00Z'))).toBe(false);
  });

  it('blocks an hour before and two hours after pick-up', () => {
    const w = blockWindow(at('2027-01-07T04:30:00Z'));
    expect(w.from.toISOString()).toBe('2027-01-07T03:30:00.000Z');
    expect(w.to.toISOString()).toBe('2027-01-07T06:30:00.000Z');
  });

  it('splits the price between driver and Zana', () => {
    expect(split(15000, 15)).toEqual({ commission: 2250, driver: 12750 });
  });

  it('refunds in full when cancelled early and keeps a share for the driver when late', () => {
    const start = at('2027-01-07T04:30:00Z');
    expect(cancelRefund(15000, start, at('2027-01-05T04:30:00Z'), 24)).toEqual({ refund: 15000, toDriver: 0, free: true });
    expect(cancelRefund(15000, start, at('2027-01-07T00:30:00Z'), 24)).toEqual({ refund: 10500, toDriver: 4500, free: false });
  });

  it('sends one reminder at a time and never repeats', () => {
    const start = at('2027-01-07T04:30:00Z');
    expect(dueReminder(start, at('2027-01-06T05:00:00Z'), '')).toEqual({ send: 24, mark: ['24'] });
    expect(dueReminder(start, at('2027-01-06T05:00:00Z'), '24')).toBeNull();
    expect(dueReminder(start, at('2027-01-07T02:31:00Z'), '24,6')).toEqual({ send: 2, mark: ['24', '6', '2'] });
    // Booked late: only the nearest reminder, the earlier ones are marked done together.
    expect(dueReminder(start, at('2027-01-07T03:00:00Z'), '')).toEqual({ send: 2, mark: ['24', '6', '2'] });
    expect(dueReminder(start, at('2027-01-07T04:10:00Z'), '24,6,2')).toEqual({ send: 0.5, mark: ['24', '6', '2', '0.5'] });
    expect(dueReminder(start, at('2027-01-07T05:00:00Z'), '')).toBeNull();
  });

  it('keeps booking lead time and reminder list in step', () => {
    expect(AIRPORT.REMINDER_HOURS).toEqual([24, 6, 2, 0.5]);
    expect(AIRPORT.MIN_LEAD_MIN).toBe(120);
  });

  it('writes a calendar file with the pick-up and two alarms', () => {
    const ics = buildIcs({ id: 'abc', startAt: at('2027-01-07T04:30:00Z'), direction: 'TO_AIRPORT', pickupAddress: 'Kimihurura, KG 7 Ave', dropoffAddress: 'Kigali Airport', driverName: 'Eric N.', plate: 'RAD 123 A' });
    expect(ics).toContain('DTSTART:20270107T043000Z');
    expect(ics).toContain('SUMMARY:Zana ride to the airport');
    expect(ics).toContain('LOCATION:Kimihurura\\, KG 7 Ave');
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
  });
});

describe('invite file', () => {
  const ride = { id: 'a1', startAt: new Date('2026-12-31T04:00:00Z'), direction: 'TO_AIRPORT', pickupAddress: 'Home', dropoffAddress: 'KGL', driverName: 'Dee', plate: 'RAB 1', riderName: 'Sam' };
  it('names the rider for the driver and the driver for the rider, with the same UID', () => {
    const rider = buildIcs(ride);
    const driver = buildIcs({ ...ride, forDriver: true });
    expect(rider).toContain('SUMMARY:Zana ride to the airport');
    expect(rider).toContain('Driver: Dee');
    expect(driver).toContain('SUMMARY:Zana airport pick-up - Sam');
    expect(driver).toContain('Rider: Sam');
    expect(rider).toContain('UID:airport-a1@zanaride.rw');
    expect(driver).toContain('UID:airport-a1@zanaride.rw');
  });
});
