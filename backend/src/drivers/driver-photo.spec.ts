jest.mock('@nestjs/schedule', () => ({ Interval: () => () => undefined, Cron: () => () => undefined }));
import { DriversService } from './drivers.service';
import { StorageService } from '../deliveries/storage.service';

function setup(label: string) {
  const prisma: any = {
    driver: { findUnique: jest.fn().mockResolvedValue({ id: 'd1', userId: 'u1', approvalStatus: 'APPROVED' }), update: jest.fn(), updateMany: jest.fn() },
    driverDocument: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ id: 'doc1' }), update: jest.fn().mockResolvedValue({ verified: true, reviewStatus: 'VERIFIED', expiresAt: null }),
      findUnique: jest.fn().mockResolvedValue({ id: 'doc1', label, fileUrl: 'https://cdn/x.jpg', driverId: 'd1', vehicleId: null, supersededAt: null, expiresAt: null, verified: false, reviewStatus: 'PENDING' }) },
    auditLog: { create: jest.fn() },
  };
  prisma.$transaction = (run: any) => run(prisma);
  const storage: any = { uploadImage: jest.fn().mockResolvedValue('https://cdn/x.jpg'), uploadPrivate: jest.fn().mockResolvedValue('private:driver-documents/a.jpg') };
  const svc: any = new DriversService(prisma, storage, {} as any);
  svc.findByUserId = jest.fn().mockResolvedValue({ id: 'd1', approvalStatus: 'APPROVED' });
  return { prisma, storage, svc };
}

describe('driver documents and profile photo', () => {
  it('keeps ID papers private and the headshot public', async () => {
    const id = setup('National ID');
    await id.svc.uploadDocument('u1', 'National ID', 'data:image/jpeg;base64,AA', undefined, '2030-01-01');
    expect(id.storage.uploadPrivate).toHaveBeenCalled();
    expect(id.storage.uploadImage).not.toHaveBeenCalled();
    const photo = setup('Profile photo');
    await photo.svc.uploadDocument('u1', 'Profile photo', 'data:image/jpeg;base64,AA');
    expect(photo.storage.uploadImage).toHaveBeenCalledWith('data:image/jpeg;base64,AA', 'driver-photos');
  });

  it('asks for an expiry date on the National ID', async () => {
    const { svc } = setup('National ID');
    await expect(svc.uploadDocument('u1', 'National ID', 'data:image/jpeg;base64,AA')).rejects.toThrow('expiry');
  });

  it('shows the approved headshot only after review', async () => {
    const { svc, prisma } = setup('Profile photo');
    await svc.verifyDocument('doc1', true, 'admin1', 'Clear face photo');
    expect(prisma.driver.update).toHaveBeenCalledWith({ where: { id: 'd1' }, data: { photoUrl: 'https://cdn/x.jpg' } });
  });

  it('recognises private file references', () => {
    expect(StorageService.isPrivateRef('private:driver-documents/a.jpg')).toBe(true);
    expect(StorageService.isPrivateRef('https://cdn/x.jpg')).toBe(false);
  });
});
