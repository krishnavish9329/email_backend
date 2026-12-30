import nodemailer from 'nodemailer';
import { SecurityProtocol } from '../../config/constants';
import { env } from '../../config/env';
import { EmailAddress } from '../../modules/email/email.types';
import { MailVerifyError } from './imap-verify';

export interface SmtpSendParams {
  host: string;
  port: number;
  security: SecurityProtocol;
  user: string;
  pass: string;
  fromName?: string | null;
  fromAddress: string;
  to: EmailAddress[];
  cc?: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  timeoutMs?: number;
}

export interface SmtpSendResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
}

function formatAddress(addr: EmailAddress): string {
  return addr.name ? `"${addr.name.replace(/"/g, '')}" <${addr.address}>` : addr.address;
}

function classifySmtpSendError(err: unknown): MailVerifyError {
  if (err instanceof MailVerifyError) {
    return err;
  }

  const errObj = err as {
    code?: string;
    responseCode?: number;
    message?: string;
  };

  const code = (errObj.code ?? '').toUpperCase();
  const message = (errObj.message ?? '').toLowerCase();

  if (
    code === 'EAUTH' ||
    errObj.responseCode === 535 ||
    errObj.responseCode === 534 ||
    message.includes('invalid login') ||
    message.includes('username and password not accepted') ||
    message.includes('authentication failed')
  ) {
    return new MailVerifyError(
      'AUTH_FAILED',
      'SMTP authentication failed. Please re-verify your mailbox app password.',
    );
  }

  if (
    code === 'ETIMEDOUT' ||
    code === 'ESOCKETTIMEDOUT' ||
    message.includes('timeout') ||
    message.includes('timed out')
  ) {
    return new MailVerifyError(
      'TIMEOUT',
      'SMTP connection timed out while sending the email.',
    );
  }

  return new MailVerifyError('NETWORK', 'Unable to send email through the SMTP server.');
}

/**
 * Sends an email via SMTP using the mailbox's decrypted credentials and provider config.
 * Enforces TLS certificate validation.
 */
export async function sendSmtpMail(params: SmtpSendParams): Promise<SmtpSendResult> {
  const timeoutMs = params.timeoutMs ?? env.SMTP_VERIFY_TIMEOUT_MS;
  const isImplicitTls =
    params.security === SecurityProtocol.SSL || params.security === SecurityProtocol.TLS;

  const transporter = nodemailer.createTransport({
    host: params.host,
    port: params.port,
    secure: isImplicitTls,
    requireTLS: params.security === SecurityProtocol.STARTTLS,
    auth: {
      user: params.user,
      pass: params.pass,
    },
    tls: {
      rejectUnauthorized: true,
    },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
  });

  try {
    const from = params.fromName
      ? `"${params.fromName.replace(/"/g, '')}" <${params.fromAddress}>`
      : params.fromAddress;

    const info = await transporter.sendMail({
      from,
      to: params.to.map(formatAddress),
      ...(params.cc && params.cc.length > 0 ? { cc: params.cc.map(formatAddress) } : {}),
      ...(params.bcc && params.bcc.length > 0 ? { bcc: params.bcc.map(formatAddress) } : {}),
      subject: params.subject,
      ...(params.text !== undefined ? { text: params.text } : {}),
      ...(params.html !== undefined ? { html: params.html } : {}),
      ...(params.inReplyTo ? { inReplyTo: params.inReplyTo } : {}),
      ...(params.references && params.references.length > 0
        ? { references: params.references }
        : {}),
    });

    return {
      messageId: info.messageId,
      accepted: info.accepted.map(String),
      rejected: info.rejected.map(String),
    };
  } catch (err) {
    throw classifySmtpSendError(err);
  } finally {
    transporter.close();
  }
}
