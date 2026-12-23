import { BadGatewayException, BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../deliveries/storage.service';
import { DriversService } from '../drivers/drivers.service';

/** Rwandan numbers typed in any local style become +250XXXXXXXXX. Others keep their digits. */
export function normalisePhone(value: unknown): string {
  const raw = String(value ?? '').replace(/[\s().-]/g, '');
  if (/^0?7\d{8}$/.test(raw)) return `+250${raw.replace(/^0/, '')}`;
  if (/^2507\d{8}$/.test(raw)) return `+${raw}`;
  return raw;
}

/** The ways an existing account may have stored the same number. */
export function phoneVariants(phone: string): string[] {
  const match = /^\+250(7\d{8})$/.exec(phone);
  return match ? [phone, phone.slice(1), `0${match[1]}`] : [phone];
}

const MERCHANT_SLOTS = [
  { slot: 'logo', label: 'Business logo', column: 'logoUrl', private: false },
  { slot: 'cover', label: 'Cover photo', column: 'coverUrl', private: false },
  { slot: 'certificate', label: 'Business certificate', column: 'businessCertificateUrl', private: true },
  { slot: 'premises', label: 'Premises photo', column: 'businessPremisesPhotoKey', private: true },
] as const;

const EXPIRING = ['Driving licence', 'National ID', 'Insurance certificate'];

/** Uploads a staff member makes for someone they are signing up in person. */
@Injectable()
export class AssistedOnboardingService {
  constructor(private prisma: PrismaService, private storage: StorageService, private drivers: DriversService) {}

  private async driverAccount(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, firstName: true, lastName: true, email: true, phone: true, driver: { select: { id: true, approvalStatus: true, isBicycle: true, vehicles: { orderBy: { createdAt: 'asc' }, take: 1 } } } },
    });
    if (!user?.driver) throw new NotFoundException('Driver account not found.');
    return { user, driver: user.driver, vehicle: user.driver.vehicles[0] };
  }

  async driverChecklist(userId: string) {
    const { user, driver, vehicle } = await this.driverAccount(userId);
    const docs = await this.prisma.driverDocument.findMany({ where: { driverId: driver.id, supersededAt: null }, orderBy: { createdAt: 'desc' } });
    const personal = [DriversService.PROFILE_PHOTO, ...DriversService.requiredDocuments((driver as any).isBicycle)];
    const forVehicle = vehicle ? [...DriversService.requiredVehicleDocuments(vehicle.vehicleType), ...DriversService.vehiclePhotoLabels(vehicle.vehicleType)] : [];
    const items = [...personal, ...forVehicle].map(label => {
      const vehicleId = forVehicle.includes(label) ? vehicle!.id : null;
      const doc = docs.find(d => d.label === label && (d.vehicleId ?? null) === vehicleId);
      return {
        key: label, label, needsExpiry: EXPIRING.includes(label), expiresAt: doc?.expiresAt ?? null,
        status: !doc ? 'MISSING' : doc.reviewStatus === 'REJECTED' ? 'REJECTED' : doc.verified ? 'VERIFIED' : 'UPLOADED',
      };
    });
    return { userId: user.id, name: [user.firstName, user.lastName].filter(Boolean).join(' '), email: user.email, phone: user.phone, locked: driver.approvalStatus === 'APPROVED', items };
  }

  async uploadDriverFile(actorId: string, userId: string, body: { label?: string; imageBase64?: string; expiresAt?: string }) {
    const checklist = await this.driverChecklist(userId);
    // An approved driver changes documents from their own app; staff only fill in new sign-ups.
    if (checklist.locked) throw new BadRequestException('This driver is already approved. They upload changes from the driver app.');
    const label = String(body.label ?? '');
    if (!checklist.items.some(item => item.key === label)) throw new BadRequestException('Unknown document.');
    if (!body.imageBase64) throw new BadRequestException('Choose a photo to upload.');
    const { vehicle } = await this.driverAccount(userId);
    const isVehicleFile = DriversService.REQUIRED_VEHICLE_DOCUMENTS.includes(label) || label.startsWith('Vehicle photo - ');
    await this.drivers.uploadDocument(userId, label, body.imageBase64, isVehicleFile ? vehicle?.id : undefined, body.expiresAt || undefined, { actorId, source: 'ADMIN_ASSISTED' });
    return this.driverChecklist(userId);
  }

  private async merchantAccount(userId: string) {
    const merchant = await this.prisma.merchant.findFirst({
      where: { userId },
      select: { id: true, status: true, businessName: true, logoUrl: true, coverUrl: true, businessCertificateUrl: true, businessPremisesPhotoKey: true, user: { select: { email: true, phone: true } } },
    });
    if (!merchant) throw new NotFoundException('Merchant account not found.');
    return merchant;
  }

  async merchantChecklist(userId: string) {
    const merchant = await this.merchantAccount(userId);
    return {
      userId, name: merchant.businessName, email: merchant.user.email, phone: merchant.user.phone, locked: merchant.status === 'APPROVED',
      items: MERCHANT_SLOTS.map(s => ({ key: s.slot, label: s.label, needsExpiry: false, expiresAt: null, status: merchant[s.column] ? 'UPLOADED' : 'MISSING', viewable: s.private && Boolean(merchant[s.column]) })),
    };
  }

  async uploadMerchantFile(actorId: string, userId: string, body: { label?: string; imageBase64?: string }) {
    const merchant = await this.merchantAccount(userId);
    if (merchant.status === 'APPROVED') throw new BadRequestException('This merchant is already approved. They change these from the merchant app.');
    const slot = MERCHANT_SLOTS.find(s => s.slot === body.label);
    if (!slot) throw new BadRequestException('Unknown file.');
    const data = String(body.imageBase64 ?? '');
    if (!data) throw new BadRequestException('Choose a file to upload.');
    const ref = slot.slot === 'certificate'
      ? await this.storage.uploadPrivateFile(data, 'merchant-certificates', 5 * 1024 * 1024)
      : slot.private
        ? await this.storage.uploadPrivate(data, 'merchant-premises')
        : await this.storage.uploadImage(data, slot.slot === 'logo' ? 'merchant-logos' : 'merchant-covers');
    if (!ref) throw new BadGatewayException('File storage is not available.');
    await this.prisma.merchant.update({ where: { id: merchant.id }, data: { [slot.column]: ref } });
    await this.prisma.auditLog.create({ data: {
      actorId, action: 'ASSISTED_MERCHANT_FILE_UPLOADED', entityType: 'Merchant', entityId: merchant.id,
      metadataJson: JSON.stringify({ slot: slot.slot, replaced: Boolean(merchant[slot.column]) }),
    } });
    return this.merchantChecklist(userId);
  }

  /** The certificate or premises photo, read from private storage and logged. */
  async readMerchantFile(actorId: string, userId: string, slotName: string) {
    const merchant = await this.merchantAccount(userId);
    const slot = MERCHANT_SLOTS.find(s => s.slot === slotName && s.private);
    const ref = slot ? merchant[slot.column] : null;
    if (!slot || !ref) throw new NotFoundException('File not found.');
    await this.prisma.auditLog.create({ data: { actorId, action: 'MERCHANT_FILE_VIEWED', entityType: 'Merchant', entityId: merchant.id, metadataJson: JSON.stringify({ slot: slot.slot }) } });
    return this.storage.readPrivate(ref);
  }

  /** Plain names of what is still outstanding, for the welcome email. */
  async missingDocuments(userId: string, role: string): Promise<string[]> {
    const checklist = role === 'DRIVER' ? await this.driverChecklist(userId) : await this.merchantChecklist(userId);
    const labels = checklist.items
      .filter(item => item.status === 'MISSING' || item.status === 'REJECTED')
      .map(item => item.label.startsWith('Vehicle photo - ') ? 'Vehicle photos' : item.label);
    return [...new Set(labels)];
  }

  /** Accounts our team opened that are still waiting for approval, so staff can finish them later. */
  async pending(type: 'DRIVER' | 'MERCHANT') {
    const logs = await this.prisma.auditLog.findMany({
      where: { action: type === 'DRIVER' ? 'ASSISTED_DRIVER_ACCOUNT_CREATED' : 'ASSISTED_MERCHANT_ACCOUNT_CREATED' },
      select: { entityId: true }, orderBy: { createdAt: 'desc' }, take: 200,
    });
    const ids = logs.map(log => log.entityId).filter((id): id is string => Boolean(id));
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids }, ...(type === 'DRIVER' ? { driver: { approvalStatus: 'PENDING' } } : { merchant: { status: 'PENDING' } }) },
      select: { id: true, firstName: true, lastName: true, phone: true, merchant: { select: { businessName: true } } },
    });
    return ids.map(id => users.find(u => u.id === id)).filter(Boolean)
      .map(u => ({ userId: u!.id, name: u!.merchant?.businessName || [u!.firstName, u!.lastName].filter(Boolean).join(' '), phone: u!.phone }));
  }
}
