import { shotsFor, validateCapture } from './remote-verification.util';

describe('remote verification', () => {
  const now = new Date('2027-01-02T10:00:00Z');
  const good = { source: 'CAMERA', takenAt: '2027-01-02T09:58:00Z', shot: 'front', lat: -1.97, lng: 30.1, sharpness: 120, brightness: 130 };

  it('accepts a fresh live camera photo and keeps only clean fields', () => {
    const r = validateCapture({ ...good, extra: 'x' }, now);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.meta.lat).toBe(-1.97); expect((r.meta as any).extra).toBeUndefined(); }
  });
  it('rejects uploads that did not come from the camera', () => {
    expect(validateCapture({ ...good, source: 'GALLERY' }, now)).toEqual({ ok: false, error: 'CAMERA_ONLY' });
    expect(validateCapture(undefined, now)).toEqual({ ok: false, error: 'CAPTURE_REQUIRED' });
  });
  it('rejects old, future or invalid capture times', () => {
    expect(validateCapture({ ...good, takenAt: '2027-01-02T09:30:00Z' }, now)).toEqual({ ok: false, error: 'CAPTURE_TOO_OLD' });
    expect(validateCapture({ ...good, takenAt: '2027-01-02T10:30:00Z' }, now)).toEqual({ ok: false, error: 'CAPTURE_TIME_IN_FUTURE' });
    expect(validateCapture({ ...good, takenAt: 'nope' }, now)).toEqual({ ok: false, error: 'CAPTURE_TIME_INVALID' });
  });
  it('drops out-of-range coordinates instead of storing them', () => {
    const r = validateCapture({ ...good, lat: 999, lng: 'x' }, now);
    expect(r.ok && r.meta.lat).toBeNull();
  });
  it('gives cars 8 shots, bikes 7, bicycles 2, and keeps labels unique', () => {
    expect(shotsFor('CAR')).toHaveLength(8);
    expect(shotsFor('MOTORCYCLE')).toHaveLength(7);
    expect(shotsFor('BICYCLE')).toHaveLength(2);
    expect(shotsFor('VAN')).toHaveLength(8);
    for (const t of ['CAR', 'MOTORCYCLE', 'BICYCLE']) {
      const labels = shotsFor(t).map(s => s.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });
});
