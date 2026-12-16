import nodemailer from 'nodemailer';
import { SecurityProtocol } from '../../config/constants';
import { env } from '../../config/env';
import { MailVerifyError } from './imap-verify';

export interface SmtpVerifyParams {
  host: string;
  port: number;
  security: SecurityProtocol;
  user: string;
  pass: string;
  timeoutMs?: number;
}

export interface SmtpVerifyResult {
  verified: true;
}

function classifySmtpError(err: unknown): MailVerifyError {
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
      'SMTP authentication failed. Check your email address and app password.',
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
      'SMTP connection timed out while contacting the mail server.',
    );
  }

  return new MailVerifyError(
    'NETWORK',
    'Unable to establish a secure SMTP connection to the mail server.',
  );
}

/**
 * Verifies SMTP login credentials using nodemailer's transporter.verify().
 * Only checks authentication/connectivity and never sends email.
 */
export async function verifySmtpLogin(params: SmtpVerifyParams): Promise<SmtpVerifyResult> {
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
    await transporter.verify();
    return { verified: true };
  } catch (err) {
    throw classifySmtpError(err);
  } finally {
    transporter.close();
  }
}
