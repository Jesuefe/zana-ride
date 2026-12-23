import { bicycleCanTake, courierClass, courierMayTake } from './bicycle.rules';

const bike = { serviceType: 'BIKE', isBicycle: false };
const cycle = { serviceType: 'BIKE', isBicycle: true };
const car = { serviceType: 'ECONOMY', isBicycle: false };
const small = { weight: 'UNDER_1KG', distanceKm: 2 };

describe('bicycle courier rules', () => {
  it('classifies couriers', () => {
    expect(courierClass(cycle)).toBe('BICYCLE');
    expect(courierClass(bike)).toBe('MOTO');
    expect(courierClass(car)).toBe('CAR');
  });
  it('a bicycle takes bicycle jobs that are small and short', () => {
    expect(courierMayTake(cycle, { ...small, vehicleType: 'BICYCLE' }, 4)).toBe(true);
    expect(courierMayTake(cycle, { weight: 'KG_1_TO_5', distanceKm: 4, vehicleType: 'BICYCLE' }, 4)).toBe(true);
    expect(courierMayTake(cycle, { ...small, distanceKm: 4.1, vehicleType: 'BICYCLE' }, 4)).toBe(false);
    expect(courierMayTake(cycle, { weight: 'KG_5_TO_10', distanceKm: 1, vehicleType: 'BICYCLE' }, 4)).toBe(false);
  });
  it('a bicycle also takes short food runs priced as motorbike jobs', () => {
    expect(bicycleCanTake({ ...small, vehicleType: 'MOTO', orderId: 'o1' }, 4)).toBe(true);
    expect(bicycleCanTake({ ...small, vehicleType: 'MOTO', merchantId: 'm1' }, 4)).toBe(true);
    expect(bicycleCanTake({ ...small, distanceKm: 6, vehicleType: 'MOTO', orderId: 'o1' }, 4)).toBe(false);
  });
  it('a bicycle never takes a plain motorbike parcel or a car job', () => {
    expect(courierMayTake(cycle, { ...small, vehicleType: 'MOTO' }, 4)).toBe(false);
    expect(courierMayTake(cycle, { ...small, vehicleType: 'CAR', orderId: 'o1' }, 4)).toBe(false);
  });
  it('motorbikes and cars never take bicycle jobs', () => {
    expect(courierMayTake(bike, { ...small, vehicleType: 'BICYCLE' }, 4)).toBe(false);
    expect(courierMayTake(car, { ...small, vehicleType: 'BICYCLE' }, 4)).toBe(false);
  });
  it('keeps existing motorbike and car behaviour', () => {
    expect(courierMayTake(bike, { vehicleType: 'MOTO' }, 4)).toBe(true);
    expect(courierMayTake(bike, { vehicleType: 'CAR' }, 4)).toBe(false);
    expect(courierMayTake(car, { vehicleType: 'CAR' }, 4)).toBe(true);
    expect(courierMayTake(car, { vehicleType: 'MOTO' }, 4)).toBe(false);
  });
});
