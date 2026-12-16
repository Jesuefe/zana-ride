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
