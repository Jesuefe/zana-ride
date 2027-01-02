import { BadRequestException, Body, Controller, Get, NotFoundException, Optional, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { SupportAgentService } from './ai-ops/support-agent.service';
import { JwtAuthGuard, Roles, RolesGuard } from './auth/roles.guard';
import { CurrentUser } from './auth/current-user.decorator';
import type { JwtPayload } from './auth/jwt.strategy';
import { tierFor } from './retention/tier.helper';
import { PrismaService } from './prisma/prisma.service';
import { EmailService } from './email/email.service';
import { escHtml } from './email/notice-template';
import { SupportCrmService } from './support-crm/support-crm.service';

const chatInclude = {
  user: { select: { id: true, firstName: true, lastName: true, phone: true, language: true, createdAt: true, role: true, merchant: { select: { businessName: true } } } },
  assignedStaff: { select: { id: true, firstName: true, lastName: true, role: true } },
  messages: { orderBy: { createdAt: 'desc' as const }, take: 1 },
};

// What the person chatting may see: never internal notes, staff ids or escalation notes.
const userMessages = {
  where: { sender: { in: ['customer', 'staff', 'system'] } },
  orderBy: { createdAt: 'asc' as const },
  select: { id: true, sender: true, text: true, authorName: true, createdAt: true },
};
const userChat = {
  id: true, status: true, topic: true, contactName: true, createdAt: true, csatScore: true,
  assignedStaff: { select: { firstName: true } },
  messages: userMessages,
};

// What a person can report, and how it is filed.
const TOPICS: Record<string, { label: string; category: string; priority?: string }> = {
  RIDE: { label: 'Ride problem', category: 'RIDE' },
  DELIVERY: { label: 'Delivery or order problem', category: 'DELIVERY' },
  PAYMENT: { label: 'Payment or wallet', category: 'PAYMENT' },
  PAYOUT: { label: 'Payout or earnings', category: 'PAYMENT' },
  REFUND: { label: 'Refund', category: 'REFUND' },
  MENU: { label: 'Menu or products', category: 'MERCHANT' },
  PACKAGING: { label: 'Packaging', category: 'MERCHANT' },
  DOCUMENTS: { label: 'Documents or approval', category: 'DRIVER' },
  ACCOUNT: { label: 'My account', category: 'ACCOUNT' },
  SAFETY: { label: 'Safety concern', category: 'SAFETY', priority: 'URGENT' },
  TECHNICAL: { label: 'App not working', category: 'TECHNICAL', priority: 'HIGH' },
  OTHER: { label: 'Something else', category: 'GENERAL' },
};

type Intake = { topic?: string; details?: string; reference?: string; name?: string; phone?: string; email?: string };

function readIntake(body: Intake) {
  const clean = (v: unknown) => String(v ?? '').trim();
  const topic = TOPICS[clean(body.topic)];
  const name = clean(body.name), phone = clean(body.phone), email = clean(body.email);
  const details = clean(body.details), reference = clean(body.reference).slice(0, 80);
  if (!topic) throw new BadRequestException('Choose what you want to report');
  if (name.length < 2 || name.length > 80) throw new BadRequestException('Enter your name');
  if (!/^\+?[0-9 ()-]{7,20}$/.test(phone)) throw new BadRequestException('Enter a phone number we can call');
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Enter a valid email address');
  if (details.length < 5 || details.length > 3000) throw new BadRequestException('Tell us what happened');
  return {
    chat: { topic: topic.label, category: topic.category, priority: topic.priority ?? 'NORMAL', contactName: name, contactPhone: phone, contactEmail: email, lastCustomerMessageAt: new Date() },
    message: reference ? `${details}\nReference: ${reference}` : details,
    technical: topic.category === 'TECHNICAL',
  };
}

async function staffName(prisma: any, id: string): Promise<string> {
  const staff = await prisma.user.findUnique({ where: { id }, select: { firstName: true } });
  return staff?.firstName?.trim() || 'Zana team';
}

// Tells the tech team by email; the chat is saved whether or not the mail goes out.
function alertTech(email: EmailService, chat: { contactName: string | null; contactPhone: string | null; contactEmail: string | null; topic: string | null }, problem: string) {
  const to = process.env.SUPPORT_ESCALATION_EMAIL || 'support@zanaride.rw';
  const rows = [['Name', chat.contactName], ['Phone', chat.contactPhone], ['Email', chat.contactEmail], ['Topic', chat.topic], ['Problem', problem]];
  void Promise.resolve(email.send(to, `[Zana support] Technical issue from ${String(chat.contactName ?? 'a user').replace(/[\r\n]+/g, ' ')}`,
    `<h3>Technical issue</h3>${rows.map(([k, v]) => `<p><b>${k}:</b> ${escHtml(v ?? '-')}</p>`).join('')}<p>Open Admin, Support, Tech tab.</p>`)).catch(() => {});
}

function isUnread(c: { lastCustomerMessageAt: Date | null; lastStaffReadAt: Date | null; lastStaffMessageAt: Date | null }) {
  const at = c.lastCustomerMessageAt;
  return Boolean(at && (!c.lastStaffReadAt || at > c.lastStaffReadAt) && (!c.lastStaffMessageAt || at > c.lastStaffMessageAt));
}
const CHAT_ROLES = ['CUSTOMER', 'MERCHANT', 'DRIVER'];

@Controller('support/chats')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER', 'MERCHANT', 'DRIVER')
export class CustomerSupportChatsController {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, @Optional() private readonly ai?: SupportAgentService) {}

  // Starts a conversation. Contact details and the problem come first, so staff can call back.
  @Post()
  async open(@CurrentUser() user: JwtPayload, @Body() body: Intake = {}) {
    const account = await this.prisma.user.findUnique({ where: { id: user.sub }, select: { id: true, role: true, status: true } });
    if (!account || !CHAT_ROLES.includes(account.role) || account.status !== 'ACTIVE') throw new BadRequestException('An active account is required');
    const existing = await this.prisma.supportChat.findFirst({ where: { userId: user.sub, status: { in: ['open', 'assigned'] } }, select: userChat, orderBy: { createdAt: 'desc' } });
    if (existing?.contactName) return existing;
    const intake = readIntake(body);
    const tag = account.role === 'CUSTOMER' ? await tierFor(this.prisma, user.sub).catch(() => null) : null;
    const perk = tag && tag.tier !== 'MEMBER' ? { tags: [tag.tier === 'GOLD' ? 'Gold member' : 'Silver member'], ...(tag.tier === 'GOLD' && intake.chat.priority === 'NORMAL' ? { priority: 'HIGH' } : {}) } : {};
    const data = { ...intake.chat, ...perk, ...(intake.technical ? { escalatedAt: new Date(), escalatedByName: 'Automatic' } : {}) };
    const first = { sender: 'customer', text: intake.message };
    const chat = existing
      ? await this.prisma.supportChat.update({ where: { id: existing.id }, data: { ...data, messages: { create: first } }, select: userChat })
      : await this.prisma.supportChat.create({ data: { ...data, userId: user.sub, messages: { create: first } }, select: userChat });
    if (intake.technical) alertTech(this.email, intake.chat, intake.message);
    void this.ai?.onCustomerMessage(chat.id);
    return chat;
  }

  @Get()
  async mine(@CurrentUser() user: JwtPayload) {
    return this.prisma.supportChat.findMany({ where: { userId: user.sub }, select: userChat, orderBy: { createdAt: 'desc' }, take: 20 });
  }

  @Get(':id')
  async one(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const chat = await this.prisma.supportChat.findFirst({ where: { id, userId: user.sub }, select: userChat });
    if (!chat) throw new NotFoundException('Support chat not found');
    return { ...chat, aiTyping: this.ai?.isTyping(id) ?? false };
  }

  @Get(':id/messages')
  async messages(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const chat = await this.prisma.supportChat.findFirst({ where: { id, userId: user.sub } });
    if (!chat) throw new NotFoundException('Support chat not found');
    return this.prisma.supportMessage.findMany({ ...userMessages, where: { chatId: id, ...userMessages.where } });
  }

  @Post(':id/messages')
  async send(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { text?: string }) {
    const text = String(body?.text ?? '').trim();
    if (!text || text.length > 4000) throw new BadRequestException('Message must contain 1–4000 characters');
    const chat = await this.prisma.supportChat.findFirst({ where: { id, userId: user.sub } });
    if (!chat) throw new NotFoundException('Support chat not found');
    const saved = await this.prisma.$transaction(async tx => {
      await tx.supportChat.update({ where: { id }, data: { lastCustomerMessageAt: new Date(), ...(chat.status === 'completed' ? { status: 'open', closedAt: null, resolvedAt: null, reopenCount: { increment: 1 } } : {}) } });
      return tx.supportMessage.create({ data: { chatId: id, sender: 'customer', text }, select: userMessages.select });
    });
    void this.ai?.onCustomerMessage(id);
    return saved;
  }
}

@Controller('admin/support/chats')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminSupportChatsController {
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, private readonly crm: SupportCrmService, @Optional() private readonly ai?: SupportAgentService) {}

  @Get()
  async list(@CurrentUser() user: JwtPayload, @Query('tab') tab = 'open', @Query('search') search = '', @Query('priority') priority = '', @Query('category') category = '') {
    // A chat opened but never written in is not waiting for anyone.
    const where: any = { messages: { some: {} } };
    if (tab === 'mine') { where.assignedStaffId = user.sub; where.status = { in: ['open', 'assigned'] }; }
    else if (tab === 'completed') where.status = 'completed';
    else if (tab === 'escalated') { where.escalationLevel = { gt: 0 }; where.status = { in: ['open', 'assigned'] }; }
    else if (tab === 'tech') { where.escalatedAt = { not: null }; where.status = { in: ['open', 'assigned'] }; }
    else where.status = { in: ['open', 'assigned'] };
    if (['LOW', 'NORMAL', 'HIGH', 'URGENT'].includes(priority.toUpperCase())) where.priority = priority.toUpperCase();
    if (category.trim() && /^[A-Z_]{2,40}$/.test(category.toUpperCase())) where.category = category.toUpperCase();
    if (search.trim()) where.user = { OR: [
      { firstName: { contains: search.trim(), mode: 'insensitive' } },
      { lastName: { contains: search.trim(), mode: 'insensitive' } },
      { phone: { contains: search.trim() } },
      { merchant: { businessName: { contains: search.trim(), mode: 'insensitive' } } },
    ] };
    const chats = await this.prisma.supportChat.findMany({ where, include: chatInclude, orderBy: [{ createdAt: 'desc' }], take: 150 });
    const cfg = await this.crm.slaConfig();
    return chats.map(chat => ({ ...this.crm.decorate(chat, cfg), lastMessage: chat.messages[0] ?? null, unread: isUnread(chat) }))
      .sort((a, b) => (['URGENT','HIGH','NORMAL','LOW'].indexOf(a.priority) - ['URGENT','HIGH','NORMAL','LOW'].indexOf(b.priority)) || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }

  // Conversations where the other person spoke last and nobody has opened it yet.
  @Get('unread-count')
  async unreadCount() {
    const rows = await this.prisma.supportChat.findMany({
      where: { status: { in: ['open', 'assigned'] }, lastCustomerMessageAt: { not: null } },
      select: { lastCustomerMessageAt: true, lastStaffReadAt: true, lastStaffMessageAt: true },
      take: 500,
    });
    return { count: rows.filter(isUnread).length };
  }

  @Get(':id/messages')
  async messages(@Param('id') id: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    return this.prisma.supportMessage.findMany({ where: { chatId: id }, orderBy: { createdAt: 'asc' } });
  }

  // A team member answers Eva about an escalated chat. Eva relays it to the customer; the note stays staff-only.
  @Post(':id/eva-reply')
  async evaReply(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { text?: string; status?: string }) {
    const text = String(body?.text ?? '').trim();
    const status = ['RESOLVED', 'IN_PROGRESS', 'NEED_INFO'].includes(String(body?.status)) ? (body.status as 'RESOLVED' | 'IN_PROGRESS' | 'NEED_INFO') : 'IN_PROGRESS';
    if (!text || text.length > 1500) throw new BadRequestException('Write 1–1500 characters for Eva');
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, tags: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    if (!chat.tags.some(t => t === 'AI escalated' || t.startsWith('Eva action:'))) throw new BadRequestException('Eva did not escalate this chat. Reply to the customer directly instead.');
    const authorName = await staffName(this.prisma, user.sub);
    await this.prisma.supportMessage.create({ data: { chatId: id, sender: 'note', text: `To Eva (${status.replace('_', ' ').toLowerCase()}): ${text}`, authorId: user.sub, authorName } });
    void this.ai?.onStaffUpdate(id, { name: authorName, status, text });
    return { ok: true };
  }

  @Post(':id/messages')
  async send(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { text?: string; sender?: string }) {
    const text = String(body?.text ?? '').trim();
    const sender = body?.sender === 'note' ? 'note' : 'staff';
    if (!text || text.length > 4000) throw new BadRequestException('Message must contain 1–4000 characters');
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, status: true, firstResponseAt: true, assignedStaffId: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    const authorName = await staffName(this.prisma, user.sub);
    return this.prisma.$transaction(async tx => {
      // The person is told whenever someone new picks up their conversation.
      if (sender === 'staff' && chat.assignedStaffId !== user.sub) await tx.supportMessage.create({ data: { chatId: id, sender: 'system', text: 'ASSIGNED', authorId: user.sub, authorName } });
      await tx.supportChat.update({ where: { id }, data: {
        ...(sender === 'staff' && chat.status === 'completed' ? { status: 'assigned', closedAt: null, resolvedAt: null } : {}),
        ...(sender === 'staff' ? { assignedStaffId: user.sub, status: 'assigned', lastStaffMessageAt: new Date(), ...(chat.firstResponseAt ? {} : { firstResponseById: user.sub, firstResponseAt: new Date() }) } : {}),
      } });
      return tx.supportMessage.create({ data: { chatId: id, sender, text, authorId: user.sub, authorName } });
    });
  }

  @Patch(':id/read')
  async markRead(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, lastCustomerMessageAt: true, lastStaffReadAt: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    if (chat.lastCustomerMessageAt && (!chat.lastStaffReadAt || chat.lastCustomerMessageAt > chat.lastStaffReadAt)) {
      return this.prisma.supportChat.update({ where: { id }, data: { lastStaffReadAt: new Date() }, select: { id: true, lastStaffReadAt: true } });
    }
    return { id, lastStaffReadAt: chat.lastStaffReadAt };
  }

  @Patch(':id/metadata')
  async updateMetadata(@Param('id') id: string, @Body() body: { priority?: string; category?: string }) {
    const data: Record<string, string> = {};
    if (body.priority !== undefined) {
      const value = body.priority.toUpperCase();
      if (!['LOW','NORMAL','HIGH','URGENT'].includes(value)) throw new BadRequestException('Invalid priority');
      data.priority = value;
    }
    if (body.category !== undefined) {
      const value = body.category.toUpperCase();
      if (!['GENERAL','PAYMENT','RIDE','DELIVERY','DRIVER','MERCHANT','ACCOUNT','SAFETY','REFUND','TECHNICAL'].includes(value)) throw new BadRequestException('Invalid category');
      data.category = value;
    }
    if (!Object.keys(data).length) throw new BadRequestException('Priority or category is required');
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    return this.prisma.supportChat.update({ where: { id }, data, include: chatInclude });
  }

  @Patch(':id/assign')
  async assign(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, status: true, assignedStaffId: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    if (chat.assignedStaffId !== user.sub) {
      const authorName = await staffName(this.prisma, user.sub);
      await this.prisma.supportMessage.create({ data: { chatId: id, sender: 'system', text: 'ASSIGNED', authorId: user.sub, authorName } });
    }
    return this.prisma.supportChat.update({ where: { id }, data: { assignedStaffId: user.sub, status: 'assigned', closedAt: null, resolvedAt: null }, include: chatInclude });
  }

  // Hands a technical problem to the tech queue: it waits there for someone to take it.
  @Patch(':id/escalate')
  async escalate(@CurrentUser() user: JwtPayload, @Param('id') id: string, @Body() body: { note?: string }) {
    const note = String(body?.note ?? '').trim();
    if (note.length < 3 || note.length > 1000) throw new BadRequestException('Say what the technical problem is');
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true, escalatedAt: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    if (chat.escalatedAt) throw new BadRequestException('This conversation is already escalated');
    const authorName = await staffName(this.prisma, user.sub);
    const updated = await this.prisma.supportChat.update({ where: { id }, data: {
      escalatedAt: new Date(), escalatedByName: authorName, escalationNote: note,
      category: 'TECHNICAL', priority: 'HIGH', status: 'open', assignedStaffId: null, closedAt: null, resolvedAt: null,
      messages: { create: [
        { sender: 'note', text: `Escalated to tech: ${note}`, authorId: user.sub, authorName },
        { sender: 'system', text: 'ESCALATED', authorId: user.sub, authorName },
      ] },
    }, include: chatInclude });
    alertTech(this.email, updated, note);
    return updated;
  }

  @Patch(':id/complete')
  async complete(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    const chat = await this.prisma.supportChat.findUnique({ where: { id }, select: { id: true } });
    if (!chat) throw new NotFoundException('Support chat not found');
    return this.prisma.supportChat.update({ where: { id }, data: { status: 'completed', closedAt: new Date(), resolvedAt: new Date(), resolvedById: user.sub }, include: chatInclude });
  }
}

@Controller('admin/customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class AdminCustomerSummaryController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id/summary')
  async summary(@Param('id') id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true, firstName: true, lastName: true, phone: true, language: true, createdAt: true, role: true,
        merchant: { select: { id: true, businessName: true, status: true, isOpen: true, orders: { orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, status: true, total: true, createdAt: true } } } },
        driver: { select: { id: true, vehicle: true, plate: true, approvalStatus: true, rating: true, trips: { orderBy: { requestedAt: 'desc' }, take: 5, select: { id: true, status: true, estimatedFare: true, finalFare: true, requestedAt: true } } } },
        wallet: { select: { balance: true, transactions: { orderBy: { createdAt: 'desc' }, where: { amount: { gt: 0 } }, take: 5, select: { amount: true, status: true, description: true, createdAt: true, reference: true } } } },
        tripsAsCustomer: { orderBy: { requestedAt: 'desc' }, take: 5, select: { id: true, status: true, estimatedFare: true, finalFare: true, requestedAt: true, driver: { select: { user: { select: { firstName: true, lastName: true, phone: true } } } } } },
        reportsReceived: { orderBy: { createdAt: 'desc' }, take: 5, select: { reason: true, details: true, createdAt: true } },
        tripReports: { orderBy: { createdAt: 'desc' }, take: 5, select: { reason: true, details: true, status: true, createdAt: true } },
        supportChats: { orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, status: true, createdAt: true, closedAt: true, messages: { orderBy: { createdAt: 'desc' }, take: 1, select: { text: true, sender: true, createdAt: true } } } },
      },
    });
    if (!user) throw new NotFoundException('Customer not found');
    const { tripsAsCustomer, reportsReceived, tripReports, supportChats, wallet, ...profile } = user;
    const activeRide = await this.prisma.trip.findFirst({
      where: { customerId: id, status: { in: ['REQUESTED', 'SEARCHING_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'RIDE_IN_PROGRESS'] } },
      orderBy: { requestedAt: 'desc' },
      select: { id: true, status: true, estimatedFare: true, finalFare: true, requestedAt: true, driver: { select: { user: { select: { firstName: true, lastName: true, phone: true } } } } },
    });
    return { ...profile, walletBalance: wallet?.balance ?? 0, topups: wallet?.transactions ?? [], rides: tripsAsCustomer.map(t => ({ ...t, fare: t.finalFare ?? t.estimatedFare, driver: t.driver?.user ?? null })), activeRide: activeRide ? { ...activeRide, fare: activeRide.finalFare ?? activeRide.estimatedFare, driver: activeRide.driver?.user ?? null } : null, complaints: [...reportsReceived, ...tripReports].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 5), earlierChats: supportChats };
  }
}
