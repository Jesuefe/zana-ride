import { ServiceType } from '@prisma/client';
import { FareService } from './fare.service';

describe('FareService', () => {
  const prisma = {
    fareConfig: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
  } as any;

  let service: FareService;

  beforeEach(() => {
    service = new FareService(prisma);
  });

  it('uses distance only for normal Moto fare', () => {
    const fares = [10, 20, 40].map(duration => service.estimateFare(ServiceType.BIKE, 8.1, duration));
    expect(fares[0]).toBe(fares[1]);
    expect(fares[1]).toBe(fares[2]);
  });

  it.each([
    [8.1, 1572],
    [12.4, 2206],
    [15.6, 2684],
  ])('matches the Kigali Moto market quote at %p km (~%p RWF)', (km, market) => {
    expect(Math.abs(service.estimateFare(ServiceType.BIKE, km, 20) - market)).toBeLessThanOrEqual(10);
  });

  it.each([
    [13.0, 14760],
    [16.0, 18000],
  ])('matches the Kigali Cab market quote at %p km (%p RWF)', (km, market) => {
    expect(service.estimateFare(ServiceType.ECONOMY, km, 30)).toBe(market);
  });

  it('adds the flat airport fee for cars only', () => {
    const airport = { lat: -1.9686, lng: 30.1395 };
    const karama = { lat: -2.005, lng: 30.165 };
    const town = { lat: -1.9441, lng: 30.0619 };
    expect(service.airportFee(ServiceType.ECONOMY, karama, airport)).toBe(3000);
    expect(service.airportFee(ServiceType.ECONOMY, airport, town)).toBe(3000);
    expect(service.airportFee(ServiceType.ECONOMY, karama, town)).toBe(0);
    expect(service.airportFee(ServiceType.BIKE, karama, airport)).toBe(0);
    // 8 km cab to the airport = 9,360 + 3,000 = 12,360 (market quote)
    expect(service.estimateFare(ServiceType.ECONOMY, 8, 17) + service.airportFee(ServiceType.ECONOMY, karama, airport)).toBe(12360);
  });

  it('does not charge waiting before ARRIVED', () => {
    expect(service.calculateWaitingFee(ServiceType.BIKE, null, new Date())).toBe(0);
  });

  it('keeps the first 10 waiting minutes free', () => {
    const arrived = new Date('2026-10-01T10:00:00+02:00');
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, 5))).toBe(0);
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, 10))).toBe(0);
  });
  it('charges waiting only after the free period', () => {
    const arrived = new Date('2026-10-01T10:00:00+02:00');
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, 11))).toBe(100);
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, 15))).toBe(500);
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, 20))).toBe(1000);
  });

  it('handles pre-arrival waiting as zero', () => {
    const now = new Date('2026-10-01T10:30:00+02:00');
    expect(service.calculateWaitingFee(ServiceType.BIKE, undefined, now)).toBe(0);
  });

  it('is safe for negative elapsed time', () => {
    const arrived = new Date('2026-10-01T10:10:00+02:00');
    expect(service.calculateWaitingFee(ServiceType.BIKE, arrived, plusMinutes(arrived, -1))).toBe(0);
  });

  it('applies the surge multiplier on top of the normal fare', () => {
    const normal = service.estimateFare(ServiceType.BIKE, 8.8, 13);
    expect(service.estimateFare(ServiceType.BIKE, 8.8, 13, 1)).toBe(normal);
    expect(service.estimateFare(ServiceType.BIKE, 8.8, 13, 1.2)).toBe(Math.round((370 + 8.8 * 148) * 1.2));
  });

  it('never applies a multiplier below 1 or invalid', () => {
    const normal = service.estimateFare(ServiceType.BIKE, 8.8, 13);
    expect(service.estimateFare(ServiceType.BIKE, 8.8, 13, 0.5)).toBe(normal);
    expect(service.estimateFare(ServiceType.BIKE, 8.8, 13, NaN)).toBe(normal);
  });
});

function plusMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60_000);
}

function outsideRush() {
  return new Date('2026-10-01T12:00:00+02:00');
}

describe('delivery fees use the moto rate card', () => {
  const { motoDeliveryFee, ROAD_FACTOR } = require('./fare.util');

  it('prices a delivery like a moto ride over road distance', () => {
    // 6 km straight ≈ 7.8 km road → 370 + 7.8 × 148 = 1,524 → 1,500
    expect(motoDeliveryFee(6)).toBe(Math.round((370 + 6 * ROAD_FACTOR * 148) / 50) * 50);
  });

  it('never goes below the moto minimum', () => {
    expect(motoDeliveryFee(0)).toBe(500);
    expect(motoDeliveryFee(NaN)).toBe(500);
  });

  it('applies the parcel weight multiplier', () => {
    expect(motoDeliveryFee(6, 2)).toBeGreaterThan(motoDeliveryFee(6));
  });
});
