import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, Roles, RolesGuard } from './auth/roles.guard';

// Zana's WhatsApp Business number lives only here (override with SUPPORT_WHATSAPP_NUMBER on the server). The apps never
// carry it: they ask for a link when a signed-in person taps the WhatsApp button, so it is not shown on screen or
// shipped in the app's code.
const DEFAULT_NUMBER = '23055332952';

@Controller('support/whatsapp')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('CUSTOMER', 'MERCHANT', 'DRIVER')
export class SupportWhatsappController {
  @Get('link')
  link() {
    const digits = String(process.env.SUPPORT_WHATSAPP_NUMBER ?? DEFAULT_NUMBER).replace(/\D/g, '');
    return { url: `https://wa.me/${digits}` };
  }
}
