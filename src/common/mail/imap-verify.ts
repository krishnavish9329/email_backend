import { ImapFlow } from 'imapflow';
import { SecurityProtocol } from '../../config/constants';
import { env } from '../../config/env';

export type MailVerifyErrorCode = 'AUTH_FAILED' | 'NETWORK' | 'TIMEOUT';

export class MailVerifyError extends Error {
  public readonly code: MailVerifyErrorCode;

  constructor(code: MailVerifyErrorCode, message: string) {
    super(message);
    this.name = 'MailVerifyError';
    this.code = code;
    Object.setPrototypeOf(this, MailVerifyError.prototype);
  }
}

export interface ImapVerifyParams {
  host: string;
  port: number;
  security: SecurityProtocol;
  user: string;
  pass: string;
  timeoutMs?: number;
}

export interface ImapVerifyResult {
  verified: true;
}

function classifyImapError(err: unknown): MailVerifyError {
  if (err instanceof MailVerifyError) {
    return err;
  }

  const errObj = err as {
    code?: string;
    authenticationFailed?: boolean;
    responseStatus?: string;
    responseText?: string;
    message?: string;
  };

  const code = (errObj.code ?? '').toUpperCase();
  const message = (errObj.message ?? '').toLowerCase();
  const responseText = (errObj.responseText ?? '').toLowerCase();

  if (
    errObj.authenticationFailed === true ||
    errObj.responseStatus === 'NO' ||
    code === 'EAUTH' ||
    message.includes('authenticationfailed') ||
    message.includes('invalid credentials') ||
    message.includes('command failed') ||
    responseText.includes('authenticationfailed') ||
    responseText.includes('invalid credentials')
  ) {
    return new MailVerifyError(
      'AUTH_FAILED',
      'IMAP authentication failed. Check your email address and app password.',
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
      'IMAP connection timed out while contacting the mail server.',
    );
  }

  return new MailVerifyError(
    'NETWORK',
    'Unable to establish a secure IMAP connection to the mail server.',
  );
}

/**
 * Verifies IMAP login credentials by connecting, authenticating, and logging out.
 * TLS certificate validation is strictly enforced.
 */
export async function verifyImapLogin(params: ImapVerifyParams): Promise<ImapVerifyResult> {
  const timeoutMs = params.timeoutMs ?? env.IMAP_TIMEOUT_MS;
  const isImplicitTls =
    params.security === SecurityProtocol.SSL || params.security === SecurityProtocol.TLS;

  const client = new ImapFlow({
    host: params.host,
    port: params.port,
    secure: isImplicitTls,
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
    logger: false,
  });

  try {
    await client.connect();
    return { verified: true };
  } catch (err) {
    throw classifyImapError(err);
  } finally {
    try {
      await client.logout();
    } catch {
      // Ignore logout errors after failed or completed verification
    }
  }
}
