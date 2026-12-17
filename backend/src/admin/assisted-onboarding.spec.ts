jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined, Cron: () => () => undefined }));
import { AssistedOnboardingService, normalisePhone, phoneVariants } from './assisted-onboarding.service';

describe('assisted onboarding', () => {
  it('turns local Rwandan numbers into +250', () => {
    for (const typed of ['0788 123 456', '788123456', '250788123456', '+250 788-123-456']) {
      expect(normalisePhone(typed)).toBe('+250788123456');
    }
    expect(normalisePhone('+2348012345678')).toBe('+2348012345678');
    expect(phoneVariants('+250788123456')).toEqual(['+250788123456', '250788123456', '0788123456']);
  });

  const make = (approvalStatus = 'PENDING') => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', firstName: 'A', lastName: 'B', driver: { id: 'd1', approvalStatus, vehicles: [{ id: 'v1', vehicleType: 'MOTORCYCLE' }] } }) },
      driverDocument: { findMany: jest.fn().mockResolvedValue([{ label: 'National ID', vehicleId: null, reviewStatus: 'PENDING', verified: false }]) },
    };
    const drivers = { uploadDocument: jest.fn().mockResolvedValue({}) };
    return { drivers, service: new AssistedOnboardingService(prisma as any, {} as any, drivers as any) };
  };

  it('lists what a motorcycle driver still owes', async () => {
    const missing = await make().service.missingDocuments('u1', 'DRIVER');
    expect(missing).toEqual(['Profile photo', 'Driving licence', 'Vehicle registration', 'Insurance certificate', 'Vehicle photos']);
  });

  it('attaches vehicle files to the vehicle and records the staff member', async () => {
    const { service, drivers } = make();
    await service.uploadDriverFile('staff1', 'u1', { label: 'Vehicle registration', imageBase64: 'data:image/jpeg;base64,AA' });
    expect(drivers.uploadDocument).toHaveBeenCalledWith('u1', 'Vehicle registration', 'data:image/jpeg;base64,AA', 'v1', undefined, { actorId: 'staff1', source: 'ADMIN_ASSISTED' });
  });

  it('does not let staff replace an approved driver\'s documents', async () => {
    const { service, drivers } = make('APPROVED');
    await expect(service.uploadDriverFile('staff1', 'u1', { label: 'National ID', imageBase64: 'x' })).rejects.toThrow('already approved');
    expect(drivers.uploadDocument).not.toHaveBeenCalled();
  });
});
