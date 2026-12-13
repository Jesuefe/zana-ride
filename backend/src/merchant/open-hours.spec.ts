import { isOpenNow, validateOpeningHours } from './open-hours';

// 2026-12-14 is a Monday (day 1). Kigali = UTC+2.
const at = (utc: string) => new Date(utc);
const week = { '1': { open: '08:00', close: '20:00' } };

describe('isOpenNow', () => {
  it('is open when no hours are set and the switch is on', () => expect(isOpenNow({ isOpen: true, openingHours: null })).toBe(true));
  it('is closed when the manual switch is off, whatever the hours', () => expect(isOpenNow({ isOpen: false, openingHours: null })).toBe(false));
  it('is open inside Kigali hours', () => expect(isOpenNow({ isOpen: true, openingHours: week }, at('2026-12-14T10:00:00Z'))).toBe(true)); // 12:00 local
  it('is closed after closing time', () => expect(isOpenNow({ isOpen: true, openingHours: week }, at('2026-12-14T18:30:00Z'))).toBe(false)); // 20:30 local
  it('is closed on a day with no hours', () => expect(isOpenNow({ isOpen: true, openingHours: week }, at('2026-12-15T10:00:00Z'))).toBe(false));
  it('handles shops that close after midnight', () => {
    const night = { '1': { open: '18:00', close: '02:00' }, '2': { open: '18:00', close: '02:00' } };
    expect(isOpenNow({ isOpen: true, openingHours: night }, at('2026-12-14T23:00:00Z'))).toBe(true); // Tue 01:00 local, still Monday's shift
    expect(isOpenNow({ isOpen: true, openingHours: night }, at('2026-12-14T17:00:00Z'))).toBe(true); // Mon 19:00
  });
});

describe('validateOpeningHours', () => {
  it('accepts a good week and null', () => { expect(validateOpeningHours(week)).toEqual(week); expect(validateOpeningHours(null)).toBeNull(); });
  it('rejects bad times and bad day keys', () => {
    expect(() => validateOpeningHours({ '1': { open: '8:00', close: '20:00' } })).toThrow();
    expect(() => validateOpeningHours({ '9': { open: '08:00', close: '20:00' } })).toThrow();
  });
});
