jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined, Cron: () => () => undefined }));
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { DriversService } from './drivers.service';

function service(prisma: any) {
  return new DriversService(prisma, {} as any, {} as any);
}

describe('vehicle picture (catalogue car shown to riders)', () => {
  it('rejects a body without make and model', async () => {
    const svc = service({ driver: { findUnique: jest.fn() } });
    await expect(svc.setVehiclePicture('d1', { make: 'Toyota' }, 'admin')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lets a driver set it once, then sends them to Operations', async () => {
    const svc: any = service({});
    svc.findByUserId = jest.fn().mockResolvedValue({ id: 'd1', vehicleModel: 'Prius' });
    await expect(svc.setOwnVehiclePicture('u1', { make: 'Toyota', model: 'Corolla' })).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('saves "Make Model" on the driver and mirrors it to the first vehicle without changing its approval status', async () => {
    const tx: any = {
      driverVehicle: { update: jest.fn().mockResolvedValue({}) },
      driver: { update: jest.fn().mockResolvedValue({ id: 'd1' }) },
      auditLog: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      driver: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', vehicle: 'old' }) },
      driverVehicle: { findFirst: jest.fn().mockResolvedValue({ id: 'v1' }) },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };
    await service(prisma).setVehiclePicture('d1', { make: ' Toyota ', model: 'Prius', color: 'White', bodyType: 'Hatchback' }, 'admin');
    expect(tx.driver.update.mock.calls[0][0].data).toMatchObject({ vehicle: 'Toyota Prius', vehicleMake: 'Toyota', vehicleModel: 'Prius', vehicleColor: 'White', vehicleBodyType: 'hatchback' });
    const vdata = tx.driverVehicle.update.mock.calls[0][0].data;
    expect(vdata).toMatchObject({ make: 'Toyota', model: 'Prius' });
    expect(vdata.status).toBeUndefined();
  });
});
