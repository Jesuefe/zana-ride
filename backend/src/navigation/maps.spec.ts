import { toPlaceFeatures } from './maps.controller';

describe('map places', () => {
  it('turns merchants and branches into points and skips bad coordinates', () => {
    const r = toPlaceFeatures(
      [
        { id: 'm1', businessName: 'Cafe Neo', branch: null, category: 'FOOD', isOpen: true, businessLat: -1.95, businessLng: 30.06 },
        { id: 'm2', businessName: 'No Pin', category: 'GOODS', businessLat: null, businessLng: null },
        { id: 'm3', businessName: 'Null Island', category: 'GOODS', businessLat: 0, businessLng: 0 },
      ],
      [{ id: 'b1', name: 'Kimironko', lat: -1.94, lng: 30.12, merchant: { businessName: 'Cafe Neo', category: 'FOOD', isOpen: false } }],
    );
    expect(r.features).toHaveLength(2);
    expect(r.features[0].geometry.coordinates).toEqual([30.06, -1.95]);
    expect(r.features[1].properties).toMatchObject({ name: 'Cafe Neo - Kimironko', open: false });
  });
});
