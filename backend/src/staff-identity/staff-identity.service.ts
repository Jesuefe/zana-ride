import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../deliveries/storage.service';
import { assignEmployeeCode, planBackfill } from './employee-code';
import { decodeDataUrl, detectImage, MAX_PHOTO_BYTES } from './photo.util';

export type Caller = { sub?: string; id?: string; role: string; accessRole?: string; accessRoles?: string[]; ip?: string; requestId?: string };
const WORK_MODES = ['ON_SITE', 'REMOTE', 'HYBRID', 'FIELD'];
const uid = (c: Caller) => c.sub ?? c.id ?? '';

@Injectable()
export class StaffIdentityService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly storage: StorageService) {}

  // ── who is asking ────────────────────────────────────────────────
  isAdmin(c: Caller) { return c.role === 'ADMIN'; }
  isHr(c: Caller) { return this.isAdmin(c) || (c.role === 'STAFF' && (c.accessRole === 'HR' || (c.accessRoles ?? []).includes('HR'))); }
  requireHr(c: Caller) { if (!this.isHr(c)) throw new ForbiddenException('HR_ONLY'); }

  private async me(c: Caller) {
    return this.prisma.staffMember.findUnique({ where: { userId: uid(c) }, select: { id: true, employeeCode: true, canViewAudit: true } });
  }
  private async actor(c: Caller) {
    const me = c.role === 'STAFF' ? await this.me(c) : null;
    return { actorId: uid(c), actorType: (c.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE') as 'ADMIN' | 'EMPLOYEE', employeeCode: me?.employeeCode ?? null, requestId: c.requestId ?? null, ip: c.ip ?? null };
  }

  async myRecord(c: Caller) { return (await this.me(c)) ?? null; }

  /** Lost phone: admin clears the authenticator. The person must sign in again and set a new one; old sessions stop working. */
  async resetAuthenticator(c: Caller, staffId: string) {
    if (!this.isAdmin(c)) throw new ForbiddenException('ADMIN_ONLY');
    const staff = await this.prisma.staffMember.findUnique({ where: { id: staffId }, select: { userId: true } });
    if (!staff?.userId) throw new NotFoundException('STAFF_NOT_FOUND');
    if (staff.userId === uid(c)) throw new ForbiddenException('CANNOT_RESET_OWN_AUTHENTICATOR');
    const a = await this.actor(c);
    await this.prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: staff.userId! }, data: { adminTotpEnabled: false, adminTotpEnabledAt: null, adminTotpSecretEnc: null, adminTotpPendingSecretEnc: null, adminTotpRecoveryCodes: null } });
      await this.audit.recordRequired({ ...a, action: 'STAFF_AUTHENTICATOR_RESET', module: 'SECURITY', entityType: 'StaffMember', entityId: staffId, result: 'SUCCESS' }, tx);
    });
    return { ok: true };
  }

  // ── employee codes ───────────────────────────────────────────────
  async backfillCodes(c: Caller, dryRun: boolean) {
    this.requireHr(c);
    const staff = await this.prisma.staffMember.findMany({ select: { id: true, name: true, email: true, userId: true, createdAt: true, employeeCode: true } });
    const counter = await this.prisma.employeeCodeCounter.findUnique({ where: { id: 1 } });
    const plan = planBackfill(staff, counter?.next ?? 1);
    if (dryRun) return { dryRun: true, ...plan };
    const a = await this.actor(c);
    await this.prisma.$transaction(async tx => {
      for (const item of plan.assignments) await assignEmployeeCode(tx as any, item.staffId);
      await this.audit.recordRequired({ ...a, action: 'EMPLOYEE_CODES_BACKFILLED', module: 'STAFF', entityType: 'StaffMember', result: 'SUCCESS', metadata: { count: plan.assignments.length } }, tx);
    });
    return { dryRun: false, assigned: plan.assignments.length };
  }

  // ── departments ──────────────────────────────────────────────────
  listDepartments() { return this.prisma.department.findMany({ orderBy: { name: 'asc' }, include: { _count: { select: { members: true } } } }); }

  async createDepartment(c: Caller, name: string) {
    this.requireHr(c);
    const clean = String(name ?? '').trim();
    if (clean.length < 2 || clean.length > 60) throw new BadRequestException('DEPARTMENT_NAME_INVALID');
    const a = await this.actor(c);
    try {
      return await this.prisma.$transaction(async tx => {
        const d = await tx.department.create({ data: { name: clean } });
        await this.audit.recordRequired({ ...a, action: 'DEPARTMENT_CREATED', module: 'STAFF', entityType: 'Department', entityId: d.id, result: 'SUCCESS', after: { name: clean } }, tx);
        return d;
      });
    } catch (e: any) { if (e?.code === 'P2002') throw new ConflictException('DEPARTMENT_EXISTS'); throw e; }
  }

  // ── profile ──────────────────────────────────────────────────────
  private publicSelect = { id: true, employeeCode: true, name: true, displayName: true, role: true, accessRole: true, department: true, departmentId: true, managerId: true, workMode: true, profileStatus: true, active: true, photoId: true, startDate: true, email: true, phone: true } as const;

  async directory(c: Caller) {
    if (!this.isHr(c) && c.role !== 'STAFF') throw new ForbiddenException();
    const rows = await this.prisma.staffMember.findMany({ where: { active: true }, select: { ...this.publicSelect, departmentRef: { select: { name: true } }, manager: { select: { id: true, name: true, employeeCode: true } } }, orderBy: { name: 'asc' } });
    // Salary is never part of the directory. Contact details only for HR.
    return rows.map(r => (this.isHr(c) ? r : { ...r, email: null, phone: null }));
  }

  async profile(c: Caller, id: string) {
    const me = c.role === 'STAFF' ? await this.me(c) : null;
    if (!this.isHr(c) && me?.id !== id) throw new ForbiddenException();
    const p = await this.prisma.staffMember.findUnique({ where: { id }, select: { ...this.publicSelect, departmentRef: { select: { name: true } }, manager: { select: { id: true, name: true, employeeCode: true } }, reports: { select: { id: true, name: true, employeeCode: true } }, photos: { orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, status: true, createdAt: true, reviewedAt: true, rejectReason: true } } } });
    if (!p) throw new NotFoundException('STAFF_NOT_FOUND');
    return p;
  }

  async updateProfile(c: Caller, id: string, data: { displayName?: string; departmentId?: string | null; managerId?: string | null; workMode?: string | null; canViewAudit?: boolean }) {
    this.requireHr(c);
    const before = await this.prisma.staffMember.findUnique({ where: { id }, select: { displayName: true, departmentId: true, managerId: true, workMode: true, canViewAudit: true } });
    if (!before) throw new NotFoundException('STAFF_NOT_FOUND');
    const update: Record<string, any> = {};
    if (data.displayName !== undefined) update.displayName = data.displayName ? String(data.displayName).trim().slice(0, 80) : null;
    if (data.workMode !== undefined) { if (data.workMode && !WORK_MODES.includes(data.workMode)) throw new BadRequestException('WORK_MODE_INVALID'); update.workMode = data.workMode || null; }
    if (data.departmentId !== undefined) {
      if (data.departmentId && !(await this.prisma.department.findUnique({ where: { id: data.departmentId } }))) throw new BadRequestException('DEPARTMENT_NOT_FOUND');
      update.departmentId = data.departmentId || null;
    }
    if (data.managerId !== undefined) {
      if (data.managerId) await this.assertNoManagerLoop(id, data.managerId);
      update.managerId = data.managerId || null;
    }
    if (data.canViewAudit !== undefined) update.canViewAudit = Boolean(data.canViewAudit);
    if (!Object.keys(update).length) throw new BadRequestException('NOTHING_TO_UPDATE');
    const a = await this.actor(c);
    return this.prisma.$transaction(async tx => {
      const row = await tx.staffMember.update({ where: { id }, data: update, select: this.publicSelect });
      await this.audit.recordRequired({ ...a, action: 'STAFF_PROFILE_UPDATED', module: 'STAFF', entityType: 'StaffMember', entityId: id, result: 'SUCCESS', before, after: update }, tx);
      return row;
    });
  }

  /** A person cannot manage themselves, and the chain of managers can never loop back. */
  async assertNoManagerLoop(staffId: string, managerId: string) {
    if (managerId === staffId) throw new BadRequestException('MANAGER_CANNOT_BE_SELF');
    let cursor: string | null = managerId;
    for (let hops = 0; cursor && hops < 50; hops++) {
      const m: { managerId: string | null } | null = await this.prisma.staffMember.findUnique({ where: { id: cursor }, select: { managerId: true } });
      if (!m) throw new BadRequestException('MANAGER_NOT_FOUND');
      if (m.managerId === staffId) throw new BadRequestException('MANAGER_LOOP');
      cursor = m.managerId;
    }
  }

  // ── photos (Bunny private storage) ───────────────────────────────
  async submitPhoto(c: Caller, staffId: string, dataUrl: string) {
    const me = c.role === 'STAFF' ? await this.me(c) : null;
    if (!this.isHr(c) && me?.id !== staffId) throw new ForbiddenException();
    const raw = decodeDataUrl(dataUrl);
    if (!raw.length) throw new BadRequestException('PHOTO_EMPTY');
    if (raw.length > MAX_PHOTO_BYTES) throw new BadRequestException('PHOTO_TOO_LARGE');
    if (!detectImage(raw)) throw new BadRequestException('PHOTO_MUST_BE_JPEG_PNG_OR_WEBP');
    const staff = await this.prisma.staffMember.findUnique({ where: { id: staffId }, select: { id: true, name: true } });
    if (!staff) throw new NotFoundException('STAFF_NOT_FOUND');
    // Re-encoded to a 512px square JPEG: drops location and camera data and anything hidden in the file.
    const sharp: any = require('sharp');
    let clean: Buffer;
    try { clean = await sharp(raw).rotate().resize(512, 512, { fit: 'cover' }).jpeg({ quality: 85 }).toBuffer(); }
    catch { throw new BadRequestException('PHOTO_UNREADABLE'); }
    const key = await this.storage.uploadPrivateBuffer(clean, 'staff-photos', 'jpg');
    const sha256 = createHash('sha256').update(clean).digest('hex');
    const a = await this.actor(c);
    return this.prisma.$transaction(async tx => {
      await tx.staffPhoto.updateMany({ where: { staffMemberId: staffId, status: 'PENDING' }, data: { status: 'REPLACED' } });
      const photo = await tx.staffPhoto.create({ data: { staffMemberId: staffId, storageKey: key, sha256, submittedById: uid(c) } });
      await this.audit.recordRequired({ ...a, action: 'STAFF_PHOTO_SUBMITTED', module: 'STAFF', entityType: 'StaffPhoto', entityId: photo.id, result: 'SUCCESS', severity: 'INFO', metadata: { staffId, sha256 } }, tx);
      return { id: photo.id, status: photo.status };
    });
  }

  pendingPhotos(c: Caller) {
    this.requireHr(c);
    return this.prisma.staffPhoto.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, select: { id: true, createdAt: true, staff: { select: { id: true, name: true, employeeCode: true } } } });
  }

  /** Nobody approves their own submission, admin included. */
  async reviewPhoto(c: Caller, photoId: string, approve: boolean, reason?: string) {
    this.requireHr(c);
    const photo = await this.prisma.staffPhoto.findUnique({ where: { id: photoId }, include: { staff: { select: { id: true, userId: true } } } });
    if (!photo) throw new NotFoundException('PHOTO_NOT_FOUND');
    if (photo.status !== 'PENDING') throw new ConflictException('PHOTO_ALREADY_REVIEWED');
    if (photo.submittedById === uid(c) || photo.staff.userId === uid(c)) throw new ForbiddenException('CANNOT_REVIEW_OWN_PHOTO');
    if (!approve && !String(reason ?? '').trim()) throw new BadRequestException('REJECT_REASON_REQUIRED');
    const a = await this.actor(c);
    const previous = approve ? await this.prisma.staffMember.findUnique({ where: { id: photo.staffMemberId }, select: { photoId: true } }) : null;
    await this.prisma.$transaction(async tx => {
      await tx.staffPhoto.update({ where: { id: photoId }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: uid(c), reviewedAt: new Date(), rejectReason: approve ? null : String(reason).trim().slice(0, 300) } });
      if (approve) {
        if (previous?.photoId) await tx.staffPhoto.update({ where: { id: previous.photoId }, data: { status: 'REPLACED' } });
        await tx.staffMember.update({ where: { id: photo.staffMemberId }, data: { photoId } });
      }
      await tx.staffNotification.create({ data: { staffMemberId: photo.staffMemberId, type: approve ? 'PHOTO_APPROVED' : 'PHOTO_REJECTED', title: approve ? 'Your photo was approved' : 'Your photo was not approved', body: approve ? null : String(reason).trim().slice(0, 300) } });
      await this.audit.recordRequired({ ...a, action: approve ? 'STAFF_PHOTO_APPROVED' : 'STAFF_PHOTO_REJECTED', module: 'STAFF', entityType: 'StaffPhoto', entityId: photoId, result: 'SUCCESS', metadata: { staffId: photo.staffMemberId } }, tx);
    });
    return { ok: true };
  }

  /** Streams the approved photo through the API. The storage address is never given out. */
  async readApprovedPhoto(c: Caller, staffId: string) {
    if (c.role !== 'STAFF' && c.role !== 'ADMIN') throw new ForbiddenException();
    const s = await this.prisma.staffMember.findUnique({ where: { id: staffId }, select: { photoId: true } });
    if (!s?.photoId) throw new NotFoundException('NO_PHOTO');
    const photo = await this.prisma.staffPhoto.findUnique({ where: { id: s.photoId } });
    if (!photo || photo.status !== 'APPROVED') throw new NotFoundException('NO_PHOTO');
    const file = await this.storage.readPrivate(photo.storageKey);
    await this.audit.record({ ...(await this.actor(c)), action: 'STAFF_PHOTO_VIEWED', module: 'STAFF', entityType: 'StaffPhoto', entityId: photo.id, result: 'SUCCESS', severity: 'INFO', metadata: { staffId } });
    return file;
  }

  /** HR can look at a pending photo before deciding. */
  async readPendingPhoto(c: Caller, photoId: string) {
    this.requireHr(c);
    const photo = await this.prisma.staffPhoto.findUnique({ where: { id: photoId } });
    if (!photo) throw new NotFoundException('PHOTO_NOT_FOUND');
    const file = await this.storage.readPrivate(photo.storageKey);
    await this.audit.record({ ...(await this.actor(c)), action: 'STAFF_PHOTO_VIEWED', module: 'STAFF', entityType: 'StaffPhoto', entityId: photo.id, result: 'SUCCESS', severity: 'INFO', metadata: { staffId: photo.staffMemberId, pending: true } });
    return file;
  }

  // ── own notifications ────────────────────────────────────────────
  async myNotifications(c: Caller) {
    const me = await this.me(c);
    if (!me) return [];
    return this.prisma.staffNotification.findMany({ where: { staffMemberId: me.id }, orderBy: { createdAt: 'desc' }, take: 50 });
  }
  async markRead(c: Caller, id: string) {
    const me = await this.me(c);
    if (!me) throw new ForbiddenException();
    await this.prisma.staffNotification.updateMany({ where: { id, staffMemberId: me.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  // ── audit viewer (separately permissioned, and itself audited) ───
  private async requireAuditAccess(c: Caller) {
    if (this.isAdmin(c)) return;
    const me = c.role === 'STAFF' ? await this.me(c) : null;
    if (!me?.canViewAudit) throw new ForbiddenException('AUDIT_ACCESS_REQUIRED');
  }

  async auditList(c: Caller, q: { module?: string; result?: string; employeeCode?: string; action?: string; from?: string; to?: string; cursor?: string; limit?: string }) {
    await this.requireAuditAccess(c);
    const where = this.auditWhere(q);
    const take = Math.min(Math.max(Number(q.limit) || 50, 1), 200);
    const rows = await this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: take + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}) });
    await this.audit.record({ ...(await this.actor(c)), action: 'AUDIT_VIEWED', module: 'AUDIT', entityType: 'AuditLog', result: 'SUCCESS', severity: 'INFO', metadata: { filters: q } });
    const next = rows.length > take ? rows[take - 1].id : null;
    return { items: rows.slice(0, take).map(r => ({ ...r, seq: r.seq?.toString() ?? null })), nextCursor: next };
  }

  private auditWhere(q: { module?: string; result?: string; employeeCode?: string; action?: string; from?: string; to?: string }) {
    const where: Record<string, any> = {};
    if (q.module) where.module = q.module;
    if (q.result) where.result = q.result;
    if (q.employeeCode) where.employeeCode = q.employeeCode;
    if (q.action) where.action = { contains: q.action, mode: 'insensitive' };
    if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
    return where;
  }

  /** Exporting is a sensitive act: it is recorded in the same transaction, and fails if it cannot be recorded. */
  async auditExport(c: Caller, q: { module?: string; result?: string; employeeCode?: string; action?: string; from?: string; to?: string }) {
    await this.requireAuditAccess(c);
    const a = await this.actor(c);
    const rows = await this.prisma.auditLog.findMany({ where: this.auditWhere(q), orderBy: { createdAt: 'desc' }, take: 5000 });
    await this.prisma.$transaction(async tx => { await this.audit.recordRequired({ ...a, action: 'AUDIT_EXPORTED', module: 'AUDIT', entityType: 'AuditLog', result: 'SUCCESS', metadata: { filters: q, rows: rows.length } }, tx); });
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const head = ['createdAt', 'seq', 'employeeCode', 'actorType', 'module', 'action', 'entityType', 'entityId', 'result', 'severity', 'ip'];
    return [head.join(','), ...rows.map(r => head.map(h => esc(h === 'createdAt' ? r.createdAt.toISOString() : (r as any)[h] ?? '')).join(','))].join('\n');
  }

  async auditVerify(c: Caller) {
    await this.requireAuditAccess(c);
    const result = await this.audit.verifyChain();
    await this.audit.record({ ...(await this.actor(c)), action: 'AUDIT_CHAIN_VERIFIED', module: 'AUDIT', entityType: 'AuditLog', result: result.ok ? 'SUCCESS' : 'FAILURE', severity: 'HIGH', metadata: result });
    return result;
  }
}
