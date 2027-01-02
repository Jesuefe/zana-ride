import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { AccessToken } from 'livekit-server-sdk';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { answerableQueues, canAnswer, DeskCaller, QUEUES } from './desk-queues';

const RING_SECONDS = 45;
const TOKEN_TTL = 3600;

@Injectable()
export class DeskCallsService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly audit: AuditService) {}

  private isStaff(c: DeskCaller) { return c.role === 'ADMIN' || c.role === 'STAFF'; }
  private requireStaff(c: DeskCaller) { if (!this.isStaff(c)) throw new ForbiddenException('STAFF_ONLY'); }

  private async token(identity: string, room: string) {
    const at = new AccessToken(this.config.get<string>('LIVEKIT_API_KEY') ?? '', this.config.get<string>('LIVEKIT_API_SECRET') ?? '', { identity, ttl: TOKEN_TTL });
    at.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true });
    return { token: await at.toJwt(), wsUrl: this.config.get<string>('LIVEKIT_URL') ?? '' };
  }

  private log(c: DeskCaller, action: string, id: string, metadata?: unknown) {
    return this.audit.record({ actorId: c.sub, actorType: c.role === 'ADMIN' ? 'ADMIN' : 'EMPLOYEE', action, module: 'CALLS', entityType: 'DeskCall', entityId: id, result: 'SUCCESS', severity: 'INFO', metadata });
  }

  /** Calls nobody picked up in time become MISSED. Done on read, so no background job is needed. */
  private async expireStale() {
    await this.prisma.deskCall.updateMany({ where: { status: 'RINGING', startedAt: { lt: new Date(Date.now() - RING_SECONDS * 1000) } }, data: { status: 'MISSED', endedAt: new Date(), endReason: 'NO_ANSWER' } });
  }

  /** Staff starts a test or internal call into a queue. The caller waits in the room until someone answers. */
  async startInternal(c: DeskCaller, queue: string, label?: string) {
    this.requireStaff(c);
    if (!QUEUES[queue]) throw new BadRequestException('UNKNOWN_QUEUE');
    const mine = await this.prisma.deskCall.findFirst({ where: { callerUserId: c.sub, status: { in: ['RINGING', 'ANSWERED'] } } });
    if (mine) throw new ConflictException('ALREADY_IN_A_CALL');
    const room = `desk_${randomUUID()}`;
    const call = await this.prisma.deskCall.create({ data: { roomName: room, queue, channel: 'INTERNAL', callerUserId: c.sub, callerLabel: (label ?? 'Staff test call').slice(0, 60) } });
    await this.log(c, 'CALL_STARTED', call.id, { queue });
    return { id: call.id, ...(await this.token(`caller_${c.sub}`, room)), roomName: room };
  }

  async queue(c: DeskCaller) {
    this.requireStaff(c);
    await this.expireStale();
    const queues = answerableQueues(c);
    const rows = await this.prisma.deskCall.findMany({ where: { status: 'RINGING', queue: { in: queues }, callerUserId: { not: c.sub } }, orderBy: { startedAt: 'asc' }, take: 20, select: { id: true, queue: true, channel: true, callerLabel: true, startedAt: true } });
    return { queues: queues.map(q => ({ key: q, label: QUEUES[q].label })), ringing: rows.map(r => ({ ...r, queueLabel: QUEUES[r.queue]?.label })) };
  }

  /** First agent to press Answer wins; everyone else gets a clear "already taken". */
  async answer(c: DeskCaller, id: string) {
    this.requireStaff(c);
    const call = await this.prisma.deskCall.findUnique({ where: { id } });
    if (!call) throw new NotFoundException('CALL_NOT_FOUND');
    if (!canAnswer(call.queue, c)) throw new ForbiddenException('NOT_YOUR_QUEUE');
    if (call.callerUserId === c.sub) throw new ForbiddenException('CANNOT_ANSWER_OWN_CALL');
    const busy = await this.prisma.deskCall.findFirst({ where: { agentUserId: c.sub, status: 'ANSWERED' } });
    if (busy) throw new ConflictException('ALREADY_IN_A_CALL');
    const won = await this.prisma.deskCall.updateMany({ where: { id, status: 'RINGING', startedAt: { gte: new Date(Date.now() - RING_SECONDS * 1000) } }, data: { status: 'ANSWERED', agentUserId: c.sub, answeredAt: new Date() } });
    if (won.count !== 1) throw new ConflictException('CALL_ALREADY_TAKEN_OR_ENDED');
    await this.log(c, 'CALL_ANSWERED', id, { queue: call.queue });
    return { id, roomName: call.roomName, ...(await this.token(`agent_${c.sub}`, call.roomName)) };
  }

  async status(c: DeskCaller, id: string) {
    this.requireStaff(c);
    await this.expireStale();
    const call = await this.prisma.deskCall.findUnique({ where: { id }, select: { id: true, status: true, callerUserId: true, agentUserId: true, endReason: true } });
    if (!call || (call.callerUserId !== c.sub && call.agentUserId !== c.sub)) throw new NotFoundException('CALL_NOT_FOUND');
    return call;
  }

  async end(c: DeskCaller, id: string) {
    this.requireStaff(c);
    const call = await this.prisma.deskCall.findUnique({ where: { id } });
    if (!call || (call.callerUserId !== c.sub && call.agentUserId !== c.sub)) throw new NotFoundException('CALL_NOT_FOUND');
    if (!['RINGING', 'ANSWERED'].includes(call.status)) return { ok: true };
    const now = new Date();
    const wasAnswered = call.status === 'ANSWERED';
    const done = await this.prisma.deskCall.updateMany({ where: { id, status: call.status }, data: { status: wasAnswered ? 'ENDED' : 'CANCELLED', endedAt: now, endedBy: c.sub, endReason: wasAnswered ? 'HANGUP' : 'CALLER_CANCELLED', durationSec: wasAnswered && call.answeredAt ? Math.round((now.getTime() - call.answeredAt.getTime()) / 1000) : null } });
    if (done.count === 1) await this.log(c, wasAnswered ? 'CALL_ENDED' : 'CALL_CANCELLED', id);
    return { ok: true };
  }

  /** Admin sees every call. Staff see the calls they made or answered. */
  async history(c: DeskCaller) {
    this.requireStaff(c);
    const where = c.role === 'ADMIN' ? {} : { OR: [{ callerUserId: c.sub }, { agentUserId: c.sub }] };
    return this.prisma.deskCall.findMany({ where, orderBy: { startedAt: 'desc' }, take: 50, select: { id: true, queue: true, channel: true, status: true, callerLabel: true, startedAt: true, answeredAt: true, durationSec: true, endReason: true } });
  }
}
