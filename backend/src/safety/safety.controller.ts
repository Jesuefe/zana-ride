import { Body, Controller, Get, Param, Patch, Post, Put, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/roles.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { SafetyService } from './safety.service';

// Every route resolves the caller's safety level on the server (ADMIN account or an active
// SafetyOfficer record) and the service enforces the permission matrix. The UI is never the boundary.
@Controller('safety')
@UseGuards(JwtAuthGuard)
export class SafetyController {
  constructor(private s: SafetyService) {}
  private a(u: JwtPayload) { return this.s.access(u); }

  @Get('me') async me(@CurrentUser() u: JwtPayload) { const a = await this.a(u); return { userId: a.userId, level: a.level }; }
  @Get('overview') async overview(@CurrentUser() u: JwtPayload) { return this.s.overview(await this.a(u)); }

  @Get('incidents') async incidents(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) { return this.s.incidents(await this.a(u), q); }
  @Get('incidents/:id') async incident(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.incident(await this.a(u), id); }
  @Post('incidents/:id/acknowledge') async ack(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note?: string }) { return this.s.acknowledge(await this.a(u), id, b?.note); }
  @Post('incidents/:id/resolve') async resolve(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note?: string }) { return this.s.resolve(await this.a(u), id, b?.note); }
  @Post('incidents/:id/note') async note(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { note?: string }) { return this.s.addNote(await this.a(u), id, b?.note); }
  @Post('incidents/:id/assign') async assign(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { officerId?: string; note?: string }) { return this.s.assign(await this.a(u), id, b ?? {}); }
  @Post('incidents/:id/escalate') async escalate(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: { level?: number; reason?: string }) { return this.s.escalate(await this.a(u), id, b ?? {}); }

  @Get('officers') async officers(@CurrentUser() u: JwtPayload) { return this.s.officers(await this.a(u)); }
  @Post('officers') async addOfficer(@CurrentUser() u: JwtPayload, @Body() b: { phone?: string; role?: string }) { return this.s.addOfficer(await this.a(u), b ?? {}); }
  @Patch('officers/:id') async updOfficer(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.updateOfficer(await this.a(u), id, b ?? {}); }
  @Get('officers/:userId/assignments') async history(@CurrentUser() u: JwtPayload, @Param('userId') id: string) { return this.s.officerHistory(await this.a(u), id); }

  @Get('investigations') async invs(@CurrentUser() u: JwtPayload, @Query('status') st?: string) { return this.s.investigations(await this.a(u), st); }
  @Post('investigations') async openInv(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.openInvestigation(await this.a(u), b ?? {}); }
  @Get('investigations/:id') async inv(@CurrentUser() u: JwtPayload, @Param('id') id: string) { return this.s.investigation(await this.a(u), id); }
  @Patch('investigations/:id') async updInv(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.updateInvestigation(await this.a(u), id, b ?? {}); }
  @Post('investigations/:id/entries') async entry(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.addEntry(await this.a(u), id, b ?? {}); }

  @Get('investigations/:id/entries/:entryId/file') async evidence(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Param('entryId') entryId: string, @Res() res: Response) {
    const f = await this.s.evidenceFile(await this.a(u), id, entryId);
    res.setHeader('Content-Type', f.contentType); res.setHeader('Content-Disposition', `inline; filename="${(f.fileName ?? 'evidence').replace(/"/g, '')}"`); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.data);
  }

  @Get('reports') async reports(@CurrentUser() u: JwtPayload, @Query('status') st?: string) { return this.s.reports(await this.a(u), st); }
  @Patch('reports/:id') async updReport(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.updateReport(await this.a(u), id, b ?? {}); }

  @Get('contacts') async contacts(@CurrentUser() u: JwtPayload) { return this.s.contacts(await this.a(u)); }
  @Post('contacts') async addContact(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.addContact(await this.a(u), b ?? {}); }
  @Patch('contacts/:id') async updContact(@CurrentUser() u: JwtPayload, @Param('id') id: string, @Body() b: any) { return this.s.updateContact(await this.a(u), id, b ?? {}); }

  @Get('config') async config(@CurrentUser() u: JwtPayload) { const a = await this.a(u); return this.s.config().then(c => ({ ...c, canEdit: a.level === 'ADMIN' })); }
  @Put('config') async setConfig(@CurrentUser() u: JwtPayload, @Body() b: any) { return this.s.setConfig(await this.a(u), b ?? {}); }

  @Get('notifications') async notifs(@CurrentUser() u: JwtPayload) { await this.a(u); return this.s.notifications(u.sub); }
  @Post('notifications/read') async read(@CurrentUser() u: JwtPayload, @Body() b: { ids?: string[] }) { await this.a(u); return this.s.markRead(u.sub, Array.isArray(b?.ids) ? b.ids.slice(0, 100) : undefined); }

  @Get('audit') async audit(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) { return this.s.auditLog(await this.a(u), q); }
  @Get('analytics') async analytics(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) { return this.s.analytics(await this.a(u), q); }
  @Get('analytics/export') async exportCsv(@CurrentUser() u: JwtPayload, @Query() q: Record<string, string>) { return this.s.exportCsv(await this.a(u), q); }
}
