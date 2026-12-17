import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import sharp from 'sharp';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../deliveries/storage.service';
import { JobsService } from '../jobs/jobs.service';
import { isValidCoordinate, isWithinServiceBounds } from '../common/geo';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const EVIDENCE_KINDS = ['STOREFRONT', 'ENTRANCE', 'SIGN', 'INTERIOR', 'DOCUMENT'];
const ENTRANCE_KINDS = ['MAIN', 'PICKUP', 'SERVICE', 'PARKING'];
const MAX_EVIDENCE = 12;
const REVIEW_TRACKS = ['location', 'entrance', 'access', 'evidence'] as const;

@Injectable()
export class MerchantPlacesService implements OnModuleInit {
  private readonly logger = new Logger(MerchantPlacesService.name);

  constructor(private prisma: PrismaService, private storage: StorageService, private jobs: JobsService) {}

  async onModuleInit() {
    // PostGIS is installed on the database image; make sure the extension exists.
    await this.prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS postgis').catch((e) => this.logger.warn(`postgis extension: ${e?.message}`));
    this.jobs.register('place.photo', (p) => this.processPhoto(p.evidenceId));
  }

  // ── helpers ─────────────────────────────────────────────────────────
  private async merchantIdFor(userId: string) {
    const m = await this.prisma.merchant.findUnique({ where: { userId }, select: { id: true } });
    if (!m) throw new ForbiddenException('No merchant profile');
    return m.id;
  }

  private async setGeom(placeId: string, lat: number, lng: number) {
    await this.prisma.$executeRawUnsafe(`UPDATE "MerchantPlace" SET geom = ST_SetSRID(ST_MakePoint($1,$2),4326)::geography WHERE id = $3`, lng, lat, placeId)
      .catch((e) => this.logger.warn(`geom update failed: ${e?.message}`));
  }

  private checkPoint(lat: unknown, lng: unknown) {
    if (!isValidCoordinate(lat, lng) || !isWithinServiceBounds(lat as number, lng as number)) throw new BadRequestException('That point is outside Rwanda — check the pin');
  }

  // Token link when a protected pull zone is configured; otherwise an API path (relative to /api/v1)
  // the app fetches with its own login. Riders get no fallback path — they only see token links.
  private link(ref?: string | null, evidenceId?: string, size = 'thumb', scope: 'merchant' | 'admin' | 'rider' = 'merchant') {
    if (!ref) return null;
    const signed = this.storage.signedUrl(ref, 600);
    if (signed || scope === 'rider') return signed;
    return scope === 'admin' ? `/admin/merchant-places/media/${evidenceId}?size=${size}` : `/merchant/place/media/${evidenceId}?size=${size}`;
  }

  private shape(place: any, scope: 'merchant' | 'admin' = 'merchant') {
    return {
      ...place,
      geom: undefined,
      evidence: (place.evidence ?? []).map((e: any) => ({
        id: e.id, kind: e.kind, state: e.state, createdAt: e.createdAt,
        thumbUrl: e.state === 'READY' ? this.link(e.thumbRef, e.id, 'thumb', scope) : null,
        imageUrl: e.state === 'READY' ? this.link(e.imageRef, e.id, 'full', scope) : null,
      })),
    };
  }

  private include = { entrances: true, accessRoutes: true, evidence: { orderBy: { createdAt: 'asc' as const } } };

  // ── merchant side ───────────────────────────────────────────────────
  async current(userId: string) {
    const merchantId = await this.merchantIdFor(userId);
    const place = await this.prisma.merchantPlace.findFirst({ where: { merchantId, branchId: null, isCurrent: true }, include: this.include });
    return place ? this.shape(place) : { empty: true };
  }

  async history(userId: string) {
    const merchantId = await this.merchantIdFor(userId);
    const rows = await this.prisma.merchantPlace.findMany({ where: { merchantId, branchId: null }, orderBy: { version: 'desc' }, select: { id: true, version: true, status: true, isCurrent: true, createdAt: true, verifiedAt: true, rejectionReason: true } });
    return rows;
  }

  /** Save the location. A verified/submitted version is never edited in place — a new draft version is cloned from it. */
  async saveDraft(userId: string, body: any) {
    const merchantId = await this.merchantIdFor(userId);
    this.checkPoint(body?.lat, body?.lng);
    const data = {
      lat: Number(body.lat), lng: Number(body.lng),
      accuracyM: body.accuracyM != null ? Number(body.accuracyM) : null,
      name: body.name?.toString().slice(0, 120) || null,
      addressText: body.addressText?.toString().slice(0, 300) || null,
      buildingName: body.buildingName?.toString().slice(0, 120) || null,
      floor: body.floor?.toString().slice(0, 40) || null,
      landmarks: body.landmarks?.toString().slice(0, 500) || null,
    };
    const cur = await this.prisma.merchantPlace.findFirst({ where: { merchantId, branchId: null, isCurrent: true }, include: { entrances: true, accessRoutes: true } });
    let id: string;
    if (cur && (cur.status === 'DRAFT' || cur.status === 'REJECTED')) {
      const moved = cur.lat !== data.lat || cur.lng !== data.lng;
      await this.prisma.merchantPlace.update({ where: { id: cur.id }, data: { ...data, status: 'DRAFT', rejectionReason: null, ...(moved ? { locationState: 'UNVERIFIED' } : {}) } });
      id = cur.id;
    } else {
      const created = await this.prisma.$transaction(async (tx) => {
        if (cur) await tx.merchantPlace.update({ where: { id: cur.id }, data: { isCurrent: false } });
        const n = await tx.merchantPlace.create({ data: { merchantId, version: (cur?.version ?? 0) + 1, isCurrent: true, status: 'DRAFT', createdById: userId, ...data } });
        if (cur) {
          // carry entrances and routes over so the merchant edits rather than re-enters
          await tx.merchantEntrance.createMany({ data: cur.entrances.map((e) => ({ placeId: n.id, kind: e.kind, lat: e.lat, lng: e.lng, description: e.description })) });
          await tx.merchantAccessRoute.createMany({ data: cur.accessRoutes.map((r) => ({ placeId: n.id, description: r.description, vehicleTypes: r.vehicleTypes, path: r.path ?? undefined, notes: r.notes })) });
        }
        return n;
      });
      id = created.id;
    }
    await this.setGeom(id, data.lat, data.lng);
    return this.current(userId);
  }

  private async draftFor(userId: string) {
    const merchantId = await this.merchantIdFor(userId);
    const place = await this.prisma.merchantPlace.findFirst({ where: { merchantId, branchId: null, isCurrent: true } });
    if (!place) throw new BadRequestException('Save the pin first');
    if (place.status !== 'DRAFT' && place.status !== 'REJECTED') throw new BadRequestException('This version is already submitted — save the pin again to start a new version');
    return place;
  }

  async addEntrance(userId: string, body: any) {
    const place = await this.draftFor(userId);
    this.checkPoint(body?.lat, body?.lng);
    const kind = ENTRANCE_KINDS.includes(body?.kind) ? body.kind : 'MAIN';
    await this.prisma.merchantEntrance.create({ data: { placeId: place.id, kind, lat: Number(body.lat), lng: Number(body.lng), description: body.description?.toString().slice(0, 300) || null } });
    await this.prisma.merchantPlace.update({ where: { id: place.id }, data: { entranceState: 'UNVERIFIED' } });
    return this.current(userId);
  }

  async removeEntrance(userId: string, id: string) {
    const place = await this.draftFor(userId);
    await this.prisma.merchantEntrance.deleteMany({ where: { id, placeId: place.id } });
    return this.current(userId);
  }

  async addRoute(userId: string, body: any) {
    const place = await this.draftFor(userId);
    const description = body?.description?.toString().trim();
    if (!description) throw new BadRequestException('Describe how to get to the entrance');
    await this.prisma.merchantAccessRoute.create({ data: { placeId: place.id, description: description.slice(0, 600), vehicleTypes: body?.vehicleTypes?.toString().slice(0, 60) || 'MOTO,CAR', notes: body?.notes?.toString().slice(0, 300) || null } });
    await this.prisma.merchantPlace.update({ where: { id: place.id }, data: { accessState: 'UNVERIFIED' } });
    return this.current(userId);
  }

  async removeRoute(userId: string, id: string) {
    const place = await this.draftFor(userId);
    await this.prisma.merchantAccessRoute.deleteMany({ where: { id, placeId: place.id } });
    return this.current(userId);
  }

  /** Photo upload: validates, stores the raw file privately, then a job compresses it and makes a thumbnail. */
  async addEvidence(userId: string, body: { kind?: string; data?: string }) {
    const place = await this.draftFor(userId);
    const count = await this.prisma.merchantPlaceEvidence.count({ where: { placeId: place.id } });
    if (count >= MAX_EVIDENCE) throw new BadRequestException(`At most ${MAX_EVIDENCE} photos per version`);
    const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body?.data ?? '');
    if (!m) throw new BadRequestException('Send a JPG, PNG or WebP photo');
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) throw new BadRequestException('Photo must be under 8 MB');
    const kind = EVIDENCE_KINDS.includes(body?.kind ?? '') ? body.kind! : 'STOREFRONT';
    const ext = m[1].split('/')[1].replace('jpeg', 'jpg');
    const rawRef = await this.storage.uploadPrivateBuffer(buffer, `places/${place.merchantId}/raw`, ext);
    const ev = await this.prisma.merchantPlaceEvidence.create({ data: { placeId: place.id, kind, rawRef, mime: m[1], bytes: buffer.length, uploadedById: userId } });
    await this.prisma.merchantPlace.update({ where: { id: place.id }, data: { evidenceState: 'UNVERIFIED' } });
    await this.jobs.enqueue('place.photo', { evidenceId: ev.id });
    return { id: ev.id, state: ev.state };
  }

  async removeEvidence(userId: string, id: string) {
    const place = await this.draftFor(userId);
    const ev = await this.prisma.merchantPlaceEvidence.findFirst({ where: { id, placeId: place.id } });
    if (!ev) throw new NotFoundException();
    await this.prisma.merchantPlaceEvidence.delete({ where: { id } });
    await Promise.all([this.storage.deletePrivate(ev.rawRef), this.storage.deletePrivate(ev.imageRef), this.storage.deletePrivate(ev.thumbRef)]);
    return this.current(userId);
  }

  /** Job: strip metadata, fix rotation, cap at 1600px, make a 360px thumbnail, then delete the raw upload. */
  async processPhoto(evidenceId: string) {
    const ev = await this.prisma.merchantPlaceEvidence.findUnique({ where: { id: evidenceId }, include: { place: { select: { merchantId: true } } } });
    if (!ev || !ev.rawRef) return;
    const raw = await this.storage.readPrivate(ev.rawRef);
    const base = sharp(raw.data, { failOn: 'none' }).rotate(); // rotate() applies EXIF orientation; output drops metadata (incl. GPS)
    const full = await base.clone().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
    const thumb = await base.clone().resize({ width: 360, height: 360, fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
    const folder = `places/${ev.place.merchantId}`;
    const imageRef = await this.storage.uploadPrivateBuffer(full, folder, 'jpg');
    const thumbRef = await this.storage.uploadPrivateBuffer(thumb, folder, 'jpg');
    await this.prisma.merchantPlaceEvidence.update({ where: { id: evidenceId }, data: { imageRef, thumbRef, bytes: full.length, mime: 'image/jpeg', state: 'READY', rawRef: null } });
    await this.storage.deletePrivate(ev.rawRef);
  }

  async submit(userId: string) {
    const place = await this.draftFor(userId);
    const [entrances, ready] = await Promise.all([
      this.prisma.merchantEntrance.count({ where: { placeId: place.id } }),
      this.prisma.merchantPlaceEvidence.count({ where: { placeId: place.id, state: 'READY' } }),
    ]);
    if (entrances < 1) throw new BadRequestException('Add at least one entrance');
    if (ready < 1) throw new BadRequestException('Add at least one photo (wait for it to finish processing)');
    await this.prisma.merchantPlace.update({
      where: { id: place.id },
      data: { status: 'SUBMITTED', submittedAt: new Date(), rejectionReason: null, locationState: 'PENDING', entranceState: 'PENDING', accessState: 'PENDING', evidenceState: 'PENDING' },
    });
    return this.current(userId);
  }

  /** Streams a processed file through the API when no token-protected pull zone is configured. */
  async mediaForMerchant(userId: string, evidenceId: string, size: string) {
    const merchantId = await this.merchantIdFor(userId);
    const ev = await this.prisma.merchantPlaceEvidence.findFirst({ where: { id: evidenceId, place: { merchantId } } });
    return this.readEvidence(ev, size);
  }

  async mediaForAdmin(evidenceId: string, size: string) {
    const ev = await this.prisma.merchantPlaceEvidence.findUnique({ where: { id: evidenceId } });
    return this.readEvidence(ev, size);
  }

  private async readEvidence(ev: any, size: string) {
    const ref = ev?.state === 'READY' ? (size === 'full' ? ev.imageRef : ev.thumbRef) : null;
    if (!ref) throw new NotFoundException();
    return this.storage.readPrivate(ref);
  }

  // ── rider / driver approach card ────────────────────────────────────
  /** Only information an admin has VERIFIED is shown, and never the raw evidence photos beyond one thumbnail per entrance-kind photo. */
  async approach(merchantId: string) {
    const place = await this.prisma.merchantPlace.findFirst({
      where: { merchantId, branchId: null, isCurrent: true, status: 'VERIFIED' },
      include: { entrances: true, accessRoutes: true, evidence: { where: { state: 'READY', kind: { in: ['ENTRANCE', 'STOREFRONT'] } }, take: 2 } },
    });
    if (!place) return { empty: true };
    return {
      name: place.name, lat: place.lat, lng: place.lng, buildingName: place.buildingName, floor: place.floor, landmarks: place.landmarks,
      entrances: place.entranceState === 'VERIFIED' ? place.entrances.map((e) => ({ kind: e.kind, lat: e.lat, lng: e.lng, description: e.description })) : [],
      access: place.accessState === 'VERIFIED' ? place.accessRoutes.map((r) => ({ description: r.description, vehicleTypes: r.vehicleTypes, notes: r.notes })) : [],
      photos: place.evidenceState === 'VERIFIED' ? place.evidence.map((e) => ({ kind: e.kind, thumbUrl: this.link(e.thumbRef, e.id, 'thumb', 'rider') })) : [],
    };
  }

  // ── admin ───────────────────────────────────────────────────────────
  async adminList(status?: string) {
    const where: any = { isCurrent: true };
    if (status && ['DRAFT', 'SUBMITTED', 'VERIFIED', 'REJECTED'].includes(status)) where.status = status;
    const rows = await this.prisma.merchantPlace.findMany({ where, orderBy: [{ submittedAt: 'asc' }, { createdAt: 'desc' }], take: 200, include: { _count: { select: { evidence: true, entrances: true } } } });
    const merchants = await this.prisma.merchant.findMany({ where: { id: { in: rows.map((r) => r.merchantId) } }, select: { id: true, businessName: true, businessAddress: true } });
    const byId = new Map(merchants.map((m) => [m.id, m]));
    return rows.map((r) => ({ id: r.id, merchantId: r.merchantId, businessName: byId.get(r.merchantId)?.businessName ?? null, version: r.version, status: r.status, lat: r.lat, lng: r.lng, submittedAt: r.submittedAt, verifiedAt: r.verifiedAt, states: { location: r.locationState, entrance: r.entranceState, access: r.accessState, evidence: r.evidenceState }, photos: r._count.evidence, entrances: r._count.entrances }));
  }

  async adminGet(id: string) {
    const place = await this.prisma.merchantPlace.findUnique({ where: { id }, include: this.include });
    if (!place) throw new NotFoundException();
    const merchant = await this.prisma.merchant.findUnique({ where: { id: place.merchantId }, select: { id: true, businessName: true, businessAddress: true, businessLat: true, businessLng: true, locationStatus: true } });
    return { merchant, place: this.shape(place, 'admin') };
  }

  /** Approve or reject each track on its own. When all four are VERIFIED the version becomes VERIFIED and the merchant's discovery coordinates are updated. */
  async adminReview(adminId: string, id: string, body: any) {
    const place = await this.prisma.merchantPlace.findUnique({ where: { id } });
    if (!place) throw new NotFoundException();
    if (place.status !== 'SUBMITTED') throw new BadRequestException('Only a submitted version can be reviewed');
    const data: any = {};
    let rejected = false;
    for (const t of REVIEW_TRACKS) {
      const v = body?.[t];
      if (v === undefined) continue;
      if (v !== 'VERIFIED' && v !== 'REJECTED') throw new BadRequestException(`${t} must be VERIFIED or REJECTED`);
      data[`${t}State`] = v;
      if (v === 'REJECTED') rejected = true;
    }
    if (rejected) {
      const reason = body?.reason?.toString().trim();
      if (!reason) throw new BadRequestException('Give the merchant a reason for the rejection');
      data.status = 'REJECTED'; data.rejectionReason = reason.slice(0, 500);
    }
    const next = { ...place, ...data };
    const allOk = REVIEW_TRACKS.every((t) => next[`${t}State`] === 'VERIFIED');
    if (allOk) { data.status = 'VERIFIED'; data.verifiedAt = new Date(); data.verifiedById = adminId; }
    await this.prisma.merchantPlace.update({ where: { id }, data });
    if (allOk) {
      await this.prisma.$transaction([
        this.prisma.merchantPlace.updateMany({ where: { merchantId: place.merchantId, branchId: place.branchId, id: { not: id }, status: 'VERIFIED' }, data: { status: 'SUPERSEDED', isCurrent: false } }),
        ...(place.branchId ? [] : [this.prisma.merchant.update({ where: { id: place.merchantId }, data: { businessLat: place.lat, businessLng: place.lng, locationStatus: 'VERIFIED', locationVerifiedAt: new Date(), locationVerifiedById: adminId } })]),
      ]);
    }
    return this.adminGet(id);
  }
}
