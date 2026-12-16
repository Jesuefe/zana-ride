import { instructionFor } from './navigation.service';

describe('navigation instructions', () => {
  it('turns', () => {
    expect(instructionFor('turn', 'left', 'KG 7 Ave')).toBe('Turn left onto KG 7 Ave');
    expect(instructionFor('turn', 'slight right', '')).toBe('Bear right');
  });
  it('roundabouts and arrival', () => {
    expect(instructionFor('roundabout', 'right', 'KN 3 Rd', 2)).toBe('At the roundabout, take exit 2 onto KN 3 Rd');
    expect(instructionFor('arrive', 'left', '')).toBe('Arrive, destination on your left');
    expect(instructionFor('arrive', null, '')).toBe('You have arrived');
  });
  it('keeps going straight on named roads', () => {
    expect(instructionFor('new name', 'straight', 'KG 11 Ave')).toBe('Continue onto KG 11 Ave');
    expect(instructionFor('continue', 'straight', 'KG 11 Ave')).toBe('Continue on KG 11 Ave');
  });
});

import { decodePolyline6, mapValhallaType } from './navigation.service';

describe('zana maps (valhalla) helpers', () => {
  it('decodes polyline6', () => {
    // two points: (38.5, -120.2) and (40.7, -120.95) at 1e6 precision
    const pts = decodePolyline6('_izlhA~rlgdF_{geC~ywl@');
    expect(pts.length).toBe(2);
    expect(pts[0][1]).toBeCloseTo(38.5, 4);
    expect(pts[0][0]).toBeCloseTo(-120.2, 4);
  });
  it('maps maneuver types', () => {
    expect(mapValhallaType(15)).toEqual({ type: 'turn', modifier: 'left' });
    expect(mapValhallaType(5)).toEqual({ type: 'arrive', modifier: 'right' });
    expect(mapValhallaType(8).type).toBe('continue');
  });
});
