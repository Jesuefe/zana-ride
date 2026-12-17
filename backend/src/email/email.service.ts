import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { ZANA_LOGO_PNG_BASE64 } from './logo';

// Transactional email for Zana. Primary path is Zana's own mail server
// (Postfix + OpenDKIM on the VPS, sending as noreply@zanaride.rw with
// SPF, DKIM and DMARC aligned on zanaride.rw). The API container reaches
// it over the Docker bridge (SMTP_HOST). Resend stays as an optional
// fallback only when SMTP isn't configured.
const KINYARWANDA_FILE_NAMES: Record<string, string> = {
  'Profile photo': 'Ifoto yawe',
  'Driving licence': 'Uruhushya rwo gutwara',
  'National ID': 'Indangamuntu',
  'Vehicle registration': "Ikarita y'ikinyabiziga (carte jaune)",
  'Insurance certificate': "Icyemezo cy'ubwishingizi",
  "Vehicle photos": "Amafoto y'ikinyabiziga",
  'Business logo': "Ikirango (logo) cy'ubucuruzi",
  'Cover photo': "Ifoto igaragara ku iduka",
  'Business certificate': "Icyemezo cy'ubucuruzi",
  'Premises photo': "Ifoto y'aho ukorera",
};

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private client: Resend | null = null;
  private smtp: Transporter | null = null;

  constructor(private config: ConfigService) {
    const host = this.config.get<string>('SMTP_HOST');
    if (host) {
      const port = Number(this.config.get<string>('SMTP_PORT') ?? 25);
      const user = this.config.get<string>('SMTP_USER');
      const pass = this.config.get<string>('SMTP_PASS');
      this.smtp = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        // The relay is on the same machine over the private Docker bridge;
        // its certificate is issued for mail.zanaride.rw, not the bridge IP.
        tls: { rejectUnauthorized: false },
        ...(user && pass ? { auth: { user, pass } } : {}),
        pool: true,
        maxConnections: 3,
        connectionTimeout: 10_000,
      });
      this.logger.log(`Email via own SMTP relay ${host}:${port}`);
    } else {
      const apiKey = this.config.get<string>('RESEND_API_KEY');
      if (apiKey) this.client = new Resend(apiKey);
      else this.logger.warn('No SMTP_HOST or RESEND_API_KEY — emails will be logged, not sent');
    }
  }

  private get fromAddress(): string {
    return this.config.get<string>('MAIL_FROM') ?? this.config.get<string>('RESEND_FROM') ?? 'Zana Ride <noreply@zanaride.rw>';
  }

  private get defaultReplyTo(): string {
    return this.config.get<string>('MAIL_REPLY_TO') ?? this.config.get<string>('RESEND_REPLY_TO') ?? 'Zana Ride Support <support@zanaride.rw>';
  }

  // Plain-text part. Mail with only HTML scores worse with spam filters.
  private toText(html: string): string {
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h[1-6]|div|li|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/[ \t]+/g, ' ')
      .replace(/\n\s*\n\s*\n+/g, '\n\n')
      .trim();
  }

  // Shared branded wrapper — a real letterhead (header bar, logo
  // mark, footer) rather than every email inventing its own bare
  // HTML. Anything passed as bodyHtml is dropped into the middle.
  private letterhead(bodyHtml: string, extraFooterHtml = ''): string {
    return `
      <div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff;">
        <div style="background: #00A082; padding: 24px 32px; text-align: center;">
          <img src="cid:zana-logo" width="64" height="64" alt="Zana" style="display: block; margin: 0 auto 10px; border-radius: 14px; background: #ffffff;" />
          <span style="color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 0.5px;">ZANA RIDE</span>
        </div>
        <div style="padding: 32px; color: #1F2937; font-size: 15px; line-height: 1.6;">
          ${bodyHtml}
        </div>
        <div style="background: #F7F5EF; padding: 20px 32px; border-top: 3px solid #FFC244;">
          <p style="margin: 0; color: #6B7280; font-size: 12px;">
            Zana Ride &middot; Kigali, Rwanda<br />
            This email was sent by Zana Ride. If you weren't expecting it, you can safely ignore it.<br />
            ${extraFooterHtml}
            <a href="https://zanaride.rw/privacy" style="color: #6B7280; text-decoration: underline;">Privacy Policy</a>
          </p>
        </div>
      </div>`;
  }

  async send(to: string, subject: string, html: string, replyTo?: string): Promise<boolean> {
    const finalReplyTo = replyTo || this.defaultReplyTo;
    if (this.smtp) {
      try {
        const info = await this.smtp.sendMail({
          from: this.fromAddress,
          to,
          subject,
          html,
          text: this.toText(html),
          replyTo: finalReplyTo,
          attachments: html.includes('cid:zana-logo')
            ? [{ filename: 'zana-logo.png', content: Buffer.from(ZANA_LOGO_PNG_BASE64, 'base64'), cid: 'zana-logo', contentType: 'image/png', contentDisposition: 'inline' as const }]
            : [],
          headers: {
            'Auto-Submitted': 'auto-generated',
            'X-Auto-Response-Suppress': 'OOF, AutoReply',
          },
        });
        this.logger.log(`Email queued for ${to.replace(/(^.).*(@.*$)/, '$1***$2')} (${info.messageId})`);
        return true;
      } catch (e: any) {
        this.logger.error(`SMTP send failed: ${e?.message}`);
        return false;
      }
    }
    if (!this.client) {
      this.logger.log(`[EMAIL DEV] To: ${to} | Subject: ${subject} (no mail transport configured)`);
      return false;
    }
    // The Resend fallback has no inline-image support here; drop the logo tag.
    html = html.replace(/<img[^>]*cid:zana-logo[^>]*>/g, '');
    try {
      const replyToList = finalReplyTo.split(',').map(s => s.trim()).filter(Boolean);
      const { error } = await this.client.emails.send({
        from: this.fromAddress, to, subject, html, text: this.toText(html),
        ...(replyToList.length ? { replyTo: replyToList } : {}),
      });
      if (error) {
        this.logger.error(`Email to ${to} failed: ${error.message}`);
        return false;
      }
      return true;
    } catch (e: any) {
      this.logger.error(`Email to ${to} failed: ${e?.message}`);
      return false;
    }
  }

  async sendPasswordResetCode(to: string, code: string): Promise<boolean> {
    return this.send(
      to,
      'Reset your Zana Ride password',
      this.letterhead(`
        <h2 style="margin: 0 0 16px;">Reset your password</h2>
        <p>Use this verification code to reset your Zana Ride password:</p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: #00A082;">${code}</p>
        <p style="color: #6B7280; font-size: 13px;">This code expires in 5 minutes. If you did not request a password reset, you can safely ignore this email.</p>
      `),
    );
  }

  async sendVerificationCode(to: string, code: string): Promise<boolean> {
    return this.send(
      to,
      'Your Zana verification code',
      this.letterhead(`
        <p>Your verification code is:</p>
        <p style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: #00A082;">${code}</p>
        <p style="color: #6B7280; font-size: 13px;">This code expires in 5 minutes. If you didn't request this, you can safely ignore this email.</p>
      `),
    );
  }


  // Welcome email for accounts opened by our team, in Kinyarwanda then English.
  async sendAssistedOnboardingCredentials(to: string, firstName: string, accountType: 'DRIVER' | 'MERCHANT', loginEmail: string, temporaryPassword: string, missing: string[] = []): Promise<boolean> {
    const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const name = escape(firstName || '');
    const driver = accountType === 'DRIVER';
    const base = driver
      ? process.env.DRIVER_APP_URL || 'https://driver.zanaride.rw'
      : process.env.MERCHANT_APP_URL || 'https://merchant.zanaride.rw';
    const loginUrl = `${base.replace(/\/$/, '')}/login`;
    const credentials = `
      <p style="margin:16px 0 4px;"><strong>Email:</strong> ${escape(loginEmail)}</p>
      <p style="margin:0;"><strong>Password:</strong></p>
      <p style="font-size:22px;font-weight:700;letter-spacing:1px;color:#00A082;word-break:break-all;margin:4px 0 16px;">${escape(temporaryPassword)}</p>
      <p style="text-align:center;margin:20px 0;"><a href="${loginUrl}" style="background:#00A082;color:#ffffff;text-decoration:none;font-weight:700;padding:14px 28px;border-radius:10px;display:inline-block;">Injira / Sign in</a></p>
      <p style="color:#6B7280;font-size:13px;text-align:center;">${loginUrl}</p>`;
    const list = (title: string, pick: 0 | 1) => missing.length
      ? `<p><strong>${title}</strong></p><ul>${missing.map(label => `<li>${escape(pick === 0 ? KINYARWANDA_FILE_NAMES[label] ?? label : label)}</li>`).join('')}</ul>`
      : '';
    return this.send(
      to,
      'Konti yawe ya Zana irateguye · Your Zana account is ready',
      this.letterhead(`
        <h2 style="margin:0 0 12px;">Murakaza neza kuri Zana, ${name}</h2>
        <p>Itsinda ryacu ryagufunguriye konti ${driver ? "y'umushoferi" : "y'umucuruzi"}. Injira ukoresheje ibi bikurikira:</p>
        ${credentials}
        <p><strong>Hindura ijambo ry'ibanga ukimara kwinjira.</strong> Iri ni iry'agateganyo. Ntugire uwo uribwira, kabone n'iyo yakubwira ko akorera Zana.</p>
        ${list('Ibyo tugikeneye:', 0)}
        <hr style="border:none;border-top:1px solid #E5E7EB;margin:24px 0;">
        <h3 style="margin:0 0 12px;">Welcome to Zana, ${name}</h3>
        <p>Our team opened your ${driver ? 'driver' : 'merchant'} account. Sign in with the email and password above.</p>
        <p><strong>Change your password as soon as you sign in.</strong> This one is temporary. Never share it, even with someone who says they work for Zana.</p>
        ${list('We still need:', 1)}
        <p style="color:#6B7280;font-size:13px;">If you did not ask for this account, contact Zana support.</p>
      `),
    );
  }

  // Admin's "compose to any email" tool — subject/body typed by the
  // admin, always wrapped in the same branded letterhead as every
  // other Zana email, rather than going out as bare unstyled text.
  async sendCustom(to: string, subject: string, message: string): Promise<boolean> {
    // Preserve line breaks from a plain-text textarea without letting
    // the admin's own text inject arbitrary HTML.
    const escaped = message
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/\n/g, '<br />');
    // A message the admin writes by hand is not an account email (code,
    // receipt), so it always says why the person got it and how to stop
    // hearing from Zana: reply with STOP and it is honoured.
    const optOut = `You are receiving this because you have a Zana account. To stop receiving messages like this, reply to this email with the word STOP.<br />`;
    return this.send(to, subject, this.letterhead(`<p>${escaped}</p>`, optOut));
  }
}
