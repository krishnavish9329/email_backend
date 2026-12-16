import nodemailer, { Transporter } from 'nodemailer';
import { env } from '../../config/env';
import { logger } from '../logger/logger';

export interface SystemMailer {
  sendRegistrationLink(to: string, username: string, link: string): Promise<void>;
  sendRegistrationOtp(to: string, firstName: string, otp: string): Promise<void>;
  sendLoginOtp(to: string, username: string, otp: string): Promise<void>;
}

export class NodemailerSystemMailer implements SystemMailer {
  private readonly transporter: Transporter;

  constructor() {
    this.transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER && env.SMTP_PASS
        ? {
            auth: {
              user: env.SMTP_USER,
              pass: env.SMTP_PASS,
            },
          }
        : {}),
    });
  }

  /**
   * Sends the account registration verification link to the user's email.
   */
  async sendRegistrationLink(to: string, username: string, link: string): Promise<void> {
    await this.transporter.sendMail({
      from: env.MAIL_FROM,
      to,
      subject: 'Create your account - Verify your email',
      text: `Hello ${username},\n\nClick the link below to continue creating your account (valid for 30 minutes):\n${link}\n\nIf you did not request this, please ignore this email.`,
      html: `<p>Hello <strong>${this.escapeHtml(username)}</strong>,</p>
<p>Click the link below to continue creating your account (valid for 30 minutes):</p>
<p><a href="${this.escapeHtml(link)}">Create your account</a></p>
<p>If you did not request this, please ignore this email.</p>`,
    });
    logger.info({ to }, 'Registration link email sent');
  }

  /**
   * Sends the 6-digit registration OTP to the user's email.
   */
  async sendRegistrationOtp(to: string, firstName: string, otp: string): Promise<void> {
    await this.transporter.sendMail({
      from: env.MAIL_FROM,
      to,
      subject: 'Your Registration Verification Code',
      text: `Hello ${firstName},\n\nYour verification OTP is: ${otp}\n\nThis code expires in 10 minutes.`,
      html: `<p>Hello <strong>${this.escapeHtml(firstName)}</strong>,</p>
<p>Your verification OTP is: <strong>${this.escapeHtml(otp)}</strong></p>
<p>This code expires in 10 minutes.</p>`,
    });
    logger.info({ to }, 'Registration OTP email sent');
  }

  /**
   * Sends a 6-digit login 2FA OTP to the user's email.
   */
  async sendLoginOtp(to: string, username: string, otp: string): Promise<void> {
    await this.transporter.sendMail({
      from: env.MAIL_FROM,
      to,
      subject: 'Your Login Verification Code',
      text: `Hello ${username},\n\nYour login verification OTP is: ${otp}\n\nThis code expires in 10 minutes.`,
      html: `<p>Hello <strong>${this.escapeHtml(username)}</strong>,</p>
<p>Your login verification OTP is: <strong>${this.escapeHtml(otp)}</strong></p>
<p>This code expires in 10 minutes.</p>`,
    });
    logger.info({ to }, 'Login OTP email sent');
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}
