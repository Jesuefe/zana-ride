import { Body, Controller, Get, Header, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/roles.guard';
import { StaffIdentityService, Caller } from './staff-identity.service';

// Deliberately not under /admin: who may do what is decided by StaffIdentityService (HR, self, audit permission),
// not by the path-based staff matrix.
@Controller('staff-identity')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'STAFF')
export class StaffIdentityController {
  constructor(private readonly svc: StaffIdentityService) {}
  private who(req: any): Caller { return { ...req.user, ip: req.ip, requestId: req.requestId }; }

  @Get('me') myRecord(@Req() req: any) { return this.svc.myRecord(this.who(req)); }
  @Get('directory') directory(@Req() req: any) { return this.svc.directory(this.who(req)); }
  @Get('staff/:id') profile(@Req() req: any, @Param('id') id: string) { return this.svc.profile(this.who(req), id); }
  @Patch('staff/:id') update(@Req() req: any, @Param('id') id: string, @Body() body: any) { return this.svc.updateProfile(this.who(req), id, body ?? {}); }

  @Post('staff/:id/reset-authenticator') resetAuth(@Req() req: any, @Param('id') id: string) { return this.svc.resetAuthenticator(this.who(req), id); }

  @Post('codes/backfill') backfill(@Req() req: any, @Body() body: { dryRun?: boolean }) { return this.svc.backfillCodes(this.who(req), body?.dryRun !== false); }

  @Get('departments') departments() { return this.svc.listDepartments(); }
  @Post('departments') createDepartment(@Req() req: any, @Body() body: { name: string }) { return this.svc.createDepartment(this.who(req), body?.name); }

  @Post('staff/:id/photo') submitPhoto(@Req() req: any, @Param('id') id: string, @Body() body: { image: string }) { return this.svc.submitPhoto(this.who(req), id, body?.image); }
  @Get('photos/pending') pending(@Req() req: any) { return this.svc.pendingPhotos(this.who(req)); }
  @Post('photos/:id/approve') approve(@Req() req: any, @Param('id') id: string) { return this.svc.reviewPhoto(this.who(req), id, true); }
  @Post('photos/:id/reject') reject(@Req() req: any, @Param('id') id: string, @Body() body: { reason: string }) { return this.svc.reviewPhoto(this.who(req), id, false, body?.reason); }

  @Get('staff/:id/photo') async photo(@Req() req: any, @Param('id') id: string, @Res() res: any) {
    const f = await this.svc.readApprovedPhoto(this.who(req), id);
    res.set({ 'Content-Type': f.contentType, 'Cache-Control': 'private, max-age=300' }).send(f.data);
  }
  @Get('photos/:id/preview') async preview(@Req() req: any, @Param('id') id: string, @Res() res: any) {
    const f = await this.svc.readPendingPhoto(this.who(req), id);
    res.set({ 'Content-Type': f.contentType, 'Cache-Control': 'no-store' }).send(f.data);
  }

  @Get('notifications') notifications(@Req() req: any) { return this.svc.myNotifications(this.who(req)); }
  @Post('notifications/:id/read') read(@Req() req: any, @Param('id') id: string) { return this.svc.markRead(this.who(req), id); }

  @Get('audit') audit(@Req() req: any, @Query() q: any) { return this.svc.auditList(this.who(req), q); }
  @Get('audit/export') @Header('Content-Type', 'text/csv') @Header('Cache-Control', 'no-store')
  auditExport(@Req() req: any, @Query() q: any) { return this.svc.auditExport(this.who(req), q); }
  @Post('audit/verify') verify(@Req() req: any) { return this.svc.auditVerify(this.who(req)); }
}
