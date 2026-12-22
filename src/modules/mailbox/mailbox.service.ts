import crypto from 'crypto';
import { decryptSecret, encryptSecret } from '../../common/crypto/secret-crypto';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  ImapVerifyParams,
  ImapVerifyResult,
  MailVerifyError,
  verifyImapLogin,
} from '../../common/mail/imap-verify';
import {
  SmtpVerifyParams,
  SmtpVerifyResult,
  verifySmtpLogin,
} from '../../common/mail/smtp-verify';
import { EmailProtocol, ProviderAuthType } from '../../config/constants';
import { env } from '../../config/env';
import { ProviderService } from '../provider/provider.service';
import { IMailboxRepository } from './mailbox.repository';
import {
  CreateMailboxInput,
  DecryptedMailboxCredentials,
  MailboxRecord,
  MailboxStatus,
  SafeMailboxDto,
  UpdateMailboxInput,
} from './mailbox.types';

export type ImapVerifierFn = (params: ImapVerifyParams) => Promise<ImapVerifyResult>;
export type SmtpVerifierFn = (params: SmtpVerifyParams) => Promise<SmtpVerifyResult>;

function toSafeMailboxDto(record: MailboxRecord): SafeMailboxDto {
  return {
    id: record.id,
    userId: record.userId,
    providerSlug: record.providerSlug,
    emailAddress: record.emailAddress,
    displayName: record.displayName,
    label: record.label,
    incomingProtocol: record.incomingProtocol,
    authType: record.authType,
    status: record.status,
    lastSyncAt: record.lastSyncAt,
    lastError: record.lastError,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function toSafeVerificationErrorMessage(err: unknown): string {
  if (err instanceof MailVerifyError) {
    switch (err.code) {
      case 'AUTH_FAILED':
        return 'App password is incorrect or 2-Step Verification is not enabled';
      case 'TIMEOUT':
        return 'Mail server connection timed out. Please try again later';
      case 'NETWORK':
        return 'Unable to connect securely to the mail server';
    }
  }
  return 'Mailbox verification failed. Please check your credentials and try again';
}

function assertSupportedScope(protocol: EmailProtocol, authType: ProviderAuthType): void {
  if (protocol !== EmailProtocol.IMAP) {
    throw AppError.badRequest(
      `Protocol "${protocol}" is not supported yet; only IMAP is currently supported`,
      ErrorCode.UNSUPPORTED_PROTOCOL,
    );
  }
  if (authType !== ProviderAuthType.APP_PASSWORD) {
    throw AppError.badRequest(
      `Auth type "${authType}" is not supported yet; only APP_PASSWORD is currently supported`,
      ErrorCode.UNSUPPORTED_AUTH_TYPE,
    );
  }
}

export class MailboxService {
  constructor(
    private readonly mailboxRepo: IMailboxRepository,
    private readonly providerService: ProviderService,
    private readonly imapVerifier: ImapVerifierFn = verifyImapLogin,
    private readonly smtpVerifier: SmtpVerifierFn = verifySmtpLogin,
  ) {}

  /**
   * Connects a new mailbox for the user with encrypted credentials in PENDING status.
   */
  async createMailbox(userId: string, input: CreateMailboxInput): Promise<SafeMailboxDto> {
    const incomingProtocol = input.incomingProtocol ?? EmailProtocol.IMAP;
    const authType = input.authType ?? ProviderAuthType.APP_PASSWORD;
    assertSupportedScope(incomingProtocol, authType);

    const existingCount = await this.mailboxRepo.countByUserId(userId);
    if (existingCount >= env.MAX_MAILBOXES_PER_USER) {
      throw AppError.badRequest(
        `Maximum limit of ${env.MAX_MAILBOXES_PER_USER} mailboxes reached`,
        ErrorCode.MAILBOX_LIMIT_EXCEEDED,
      );
    }

    const normalizedEmail = input.emailAddress.trim().toLowerCase();
    const connectionConfig = await this.providerService.getConnectionConfig(
      input.providerSlug,
      incomingProtocol,
    );

    if (connectionConfig.authType !== authType) {
      throw AppError.badRequest(
        `Provider "${connectionConfig.slug}" does not support auth type "${authType}"`,
        ErrorCode.UNSUPPORTED_AUTH_TYPE,
      );
    }

    const resolvedByDomain = await this.providerService.resolveByEmail(normalizedEmail);
    if (resolvedByDomain.slug !== connectionConfig.slug) {
      throw AppError.badRequest(
        'Email domain does not match the selected provider',
        ErrorCode.MAILBOX_DOMAIN_MISMATCH,
      );
    }

    const duplicate = await this.mailboxRepo.findByUserAndEmail(userId, normalizedEmail);
    if (duplicate) {
      throw AppError.conflict(
        'Mailbox already connected for this email address',
        ErrorCode.MAILBOX_ALREADY_EXISTS,
      );
    }

    const mailboxId = crypto.randomUUID();
    const encrypted = encryptSecret(input.appPassword, mailboxId);

    const created = await this.mailboxRepo.create({
      id: mailboxId,
      userId,
      providerSlug: connectionConfig.slug,
      emailAddress: normalizedEmail,
      displayName: input.displayName ?? null,
      label: input.label ?? null,
      incomingProtocol,
      authType,
      credentialCipher: encrypted.cipher,
      credentialIv: encrypted.iv,
      credentialTag: encrypted.authTag,
      keyVersion: encrypted.keyVersion,
      status: MailboxStatus.PENDING,
    });

    return toSafeMailboxDto(created);
  }

  /**
   * Tests IMAP and SMTP login for a user's mailbox and updates its verification status.
   */
  async verifyMailbox(userId: string, mailboxId: string): Promise<SafeMailboxDto> {
    const mailbox = await this.mailboxRepo.findByIdAndUserId(mailboxId, userId);
    if (!mailbox) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }

    assertSupportedScope(mailbox.incomingProtocol, mailbox.authType);

    const connectionConfig = await this.providerService.getConnectionConfig(
      mailbox.providerSlug,
      mailbox.incomingProtocol,
    );

    const plainPassword = decryptSecret(
      {
        cipher: mailbox.credentialCipher,
        iv: mailbox.credentialIv,
        authTag: mailbox.credentialTag,
        keyVersion: mailbox.keyVersion,
      },
      mailbox.id,
    );

    try {
      await this.imapVerifier({
        host: connectionConfig.incoming.host,
        port: connectionConfig.incoming.port,
        security: connectionConfig.incoming.security,
        user: mailbox.emailAddress,
        pass: plainPassword,
      });

      await this.smtpVerifier({
        host: connectionConfig.smtp.host,
        port: connectionConfig.smtp.port,
        security: connectionConfig.smtp.security,
        user: mailbox.emailAddress,
        pass: plainPassword,
      });

      const updated = await this.mailboxRepo.updateStatus(
        mailbox.id,
        MailboxStatus.VERIFIED,
        null,
      );
      if (!updated) {
        throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
      }
      return toSafeMailboxDto(updated);
    } catch (err) {
      if (err instanceof AppError && err.code === ErrorCode.MAILBOX_NOT_FOUND) {
        throw err;
      }
      const safeMessage = toSafeVerificationErrorMessage(err);
      await this.mailboxRepo.updateStatus(mailbox.id, MailboxStatus.FAILED, safeMessage);
      throw AppError.badRequest(safeMessage, ErrorCode.MAILBOX_VERIFICATION_FAILED);
    }
  }

  /**
   * Lists all mailboxes belonging to the authenticated user (safe fields only).
   */
  async listMailboxes(userId: string): Promise<SafeMailboxDto[]> {
    const mailboxes = await this.mailboxRepo.findByUserId(userId);
    return mailboxes.map(toSafeMailboxDto);
  }

  /**
   * Updates mailbox metadata or replaces the app password (which resets status to PENDING).
   */
  async updateMailbox(
    userId: string,
    mailboxId: string,
    input: UpdateMailboxInput,
  ): Promise<SafeMailboxDto> {
    const existing = await this.mailboxRepo.findByIdAndUserId(mailboxId, userId);
    if (!existing) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }

    const updateData: Parameters<IMailboxRepository['update']>[2] = {};
    if (input.displayName !== undefined) {
      updateData.displayName = input.displayName;
    }
    if (input.label !== undefined) {
      updateData.label = input.label;
    }
    if (input.appPassword !== undefined) {
      const encrypted = encryptSecret(input.appPassword, existing.id);
      updateData.credentialCipher = encrypted.cipher;
      updateData.credentialIv = encrypted.iv;
      updateData.credentialTag = encrypted.authTag;
      updateData.keyVersion = encrypted.keyVersion;
      updateData.status = MailboxStatus.PENDING;
      updateData.lastError = null;
    }

    const updated = await this.mailboxRepo.update(mailboxId, userId, updateData);
    if (!updated) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }
    return toSafeMailboxDto(updated);
  }

  /**
   * Deletes a mailbox owned by the user (cascading stored emails and attachments).
   */
  async deleteMailbox(userId: string, mailboxId: string): Promise<{ deleted: true; id: string }> {
    const deleted = await this.mailboxRepo.deleteByIdAndUserId(mailboxId, userId);
    if (!deleted) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }
    return { deleted: true, id: mailboxId };
  }

  /**
   * Verifies that the mailbox exists and is owned by the given user.
   * Used by other modules (e.g., EmailService) instead of accessing MailboxRepository directly.
   */
  async assertOwnership(userId: string, mailboxId: string): Promise<SafeMailboxDto> {
    const mailbox = await this.mailboxRepo.findByIdAndUserId(mailboxId, userId);
    if (!mailbox) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }
    return toSafeMailboxDto(mailbox);
  }

  /**
   * Internal service method (no HTTP route) for future sync module.
   * Returns decrypted credentials for a mailbox.
   */
  async getDecryptedCredentials(mailboxId: string): Promise<DecryptedMailboxCredentials> {
    const mailbox = await this.mailboxRepo.findById(mailboxId);
    if (!mailbox) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }

    const password = decryptSecret(
      {
        cipher: mailbox.credentialCipher,
        iv: mailbox.credentialIv,
        authTag: mailbox.credentialTag,
        keyVersion: mailbox.keyVersion,
      },
      mailbox.id,
    );

    return {
      mailboxId: mailbox.id,
      userId: mailbox.userId,
      providerSlug: mailbox.providerSlug,
      emailAddress: mailbox.emailAddress,
      incomingProtocol: mailbox.incomingProtocol,
      authType: mailbox.authType,
      password,
    };
  }

  /**
   * Internal service method (no HTTP route) for future sync module.
   * Updates mailbox status and optional error message.
   */
  async markStatus(
    mailboxId: string,
    status: MailboxStatus,
    error?: string,
  ): Promise<SafeMailboxDto> {
    const updated = await this.mailboxRepo.updateStatus(mailboxId, status, error ?? null);
    if (!updated) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }
    return toSafeMailboxDto(updated);
  }

  /**
   * Internal service method (no HTTP route) for future sync module.
   * Lists all verified mailboxes.
   */
  async listVerifiedMailboxes(): Promise<SafeMailboxDto[]> {
    const records = await this.mailboxRepo.findVerified();
    return records.map(toSafeMailboxDto);
  }

  /**
   * Internal service method (no HTTP route) for sync module.
   * Updates lastSyncAt timestamp and clears lastError after a successful sync.
   */
  async markSynced(mailboxId: string): Promise<SafeMailboxDto> {
    const updated = await this.mailboxRepo.updateLastSyncAt(mailboxId);
    if (!updated) {
      throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
    }
    return toSafeMailboxDto(updated);
  }
}
