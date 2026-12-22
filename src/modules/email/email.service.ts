import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { sanitizeEmailHtml } from '../../common/sanitize/html-sanitizer';
import { MailboxService } from '../mailbox/mailbox.service';
import { IEmailRepository } from './email.repository';
import {
  AttachmentDto,
  EmailCursor,
  EmailDetailDto,
  EmailListItemDto,
  FolderCountDto,
  ListEmailsQuery,
  PaginatedEmailsResult,
  SaveEmailResult,
  SaveManyEmailsResult,
  SaveParsedEmailInput,
  UpdateEmailFlagsInput,
} from './email.types';

function encodeCursor(item: EmailListItemDto): string {
  const payload = JSON.stringify({
    date: item.date.toISOString(),
    id: item.id,
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

function decodeCursor(raw: string): EmailCursor {
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as { date?: unknown; id?: unknown };
    if (typeof parsed.date !== 'string' || typeof parsed.id !== 'string' || !parsed.id) {
      throw new Error('Invalid cursor structure');
    }
    const date = new Date(parsed.date);
    if (Number.isNaN(date.getTime())) {
      throw new Error('Invalid cursor date');
    }
    return { date, id: parsed.id };
  } catch {
    throw AppError.badRequest('Invalid pagination cursor', ErrorCode.VALIDATION_ERROR);
  }
}

function toAttachmentDto(att: {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  partId: string;
  contentId: string | null;
}): AttachmentDto {
  return {
    id: att.id,
    filename: att.filename,
    mimeType: att.mimeType,
    size: att.size,
    partId: att.partId,
    contentId: att.contentId,
  };
}

export class EmailService {
  constructor(
    private readonly emailRepo: IEmailRepository,
    private readonly mailboxService: MailboxService,
  ) {}

  /**
   * Idempotently saves a single parsed email (and attachment metadata) for future sync.
   * Duplicate (mailboxId, folder, uid) records are ignored without throwing.
   */
  async saveParsedEmail(input: SaveParsedEmailInput): Promise<SaveEmailResult> {
    return this.emailRepo.saveIdempotent(input);
  }

  /**
   * Idempotently saves multiple parsed emails for future sync.
   * Duplicate (mailboxId, folder, uid) records are skipped without throwing.
   */
  async saveMany(inputs: SaveParsedEmailInput[]): Promise<SaveManyEmailsResult> {
    return this.emailRepo.saveManyIdempotent(inputs);
  }

  /**
   * Lists emails for a mailbox owned by the user using cursor pagination (date DESC, id DESC).
   * Returns metadata and snippets without full email bodies.
   */
  async listEmails(
    userId: string,
    mailboxId: string,
    query: ListEmailsQuery,
  ): Promise<PaginatedEmailsResult> {
    await this.mailboxService.assertOwnership(userId, mailboxId);

    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const result = await this.emailRepo.listByMailbox(mailboxId, {
      limit: query.limit,
      cursor,
      folder: query.folder,
      unread: query.unread,
      q: query.q,
    });

    const lastItem = result.items[result.items.length - 1];
    const nextCursor = result.hasMore && lastItem ? encodeCursor(lastItem) : null;

    return {
      items: result.items,
      nextCursor,
    };
  }

  /**
   * Retrieves a single email by ID with sanitized HTML body and attachment metadata.
   * Enforces mailbox ownership via MailboxService.
   */
  async getEmailById(
    userId: string,
    emailId: string,
    options: { blockRemoteImages?: boolean } = {},
  ): Promise<EmailDetailDto> {
    const email = await this.emailRepo.findById(emailId);
    if (!email) {
      throw AppError.notFound('Email not found', ErrorCode.EMAIL_NOT_FOUND);
    }

    await this.mailboxService.assertOwnership(userId, email.mailboxId);

    const attachments = await this.emailRepo.findAttachmentsByEmailId(email.id);
    const sanitizedHtml = sanitizeEmailHtml(email.bodyHtml, {
      blockRemoteImages: options.blockRemoteImages ?? false,
    });

    return {
      id: email.id,
      mailboxId: email.mailboxId,
      folder: email.folder,
      uid: email.uid,
      messageId: email.messageId,
      fromName: email.fromName,
      fromAddress: email.fromAddress,
      toAddresses: email.toAddresses,
      ccAddresses: email.ccAddresses,
      subject: email.subject,
      snippet: email.snippet,
      date: email.date,
      isRead: email.isRead,
      isStarred: email.isStarred,
      hasAttachments: email.hasAttachments,
      createdAt: email.createdAt,
      bodyText: email.bodyText,
      bodyHtml: sanitizedHtml,
      attachments: attachments.map(toAttachmentDto),
    };
  }

  /**
   * Updates read/starred flags on an email owned by the user.
   */
  async updateEmailFlags(
    userId: string,
    emailId: string,
    input: UpdateEmailFlagsInput,
  ): Promise<EmailListItemDto> {
    const email = await this.emailRepo.findById(emailId);
    if (!email) {
      throw AppError.notFound('Email not found', ErrorCode.EMAIL_NOT_FOUND);
    }

    await this.mailboxService.assertOwnership(userId, email.mailboxId);

    const updated = await this.emailRepo.updateFlags(emailId, input);
    if (!updated) {
      throw AppError.notFound('Email not found', ErrorCode.EMAIL_NOT_FOUND);
    }
    return updated;
  }

  /**
   * Soft-deletes an email locally (sets is_deleted = true) after verifying ownership.
   */
  async softDeleteEmail(userId: string, emailId: string): Promise<{ deleted: true; id: string }> {
    const email = await this.emailRepo.findById(emailId);
    if (!email) {
      throw AppError.notFound('Email not found', ErrorCode.EMAIL_NOT_FOUND);
    }

    await this.mailboxService.assertOwnership(userId, email.mailboxId);

    const deleted = await this.emailRepo.softDelete(emailId);
    if (!deleted) {
      throw AppError.notFound('Email not found', ErrorCode.EMAIL_NOT_FOUND);
    }
    return { deleted: true, id: emailId };
  }

  /**
   * Returns folder-wise email counts (total, unread, read) for a mailbox owned by the user.
   */
  async getFolderCounts(userId: string, mailboxId: string): Promise<FolderCountDto[]> {
    await this.mailboxService.assertOwnership(userId, mailboxId);
    return this.emailRepo.getFolderCounts(mailboxId);
  }

  /**
   * Internal service method (no HTTP route) for sync module.
   * Returns the highest synced IMAP UID for a given mailbox and folder (0 if none).
   */
  async getMaxUid(mailboxId: string, folder: string): Promise<number> {
    return this.emailRepo.getMaxUid(mailboxId, folder);
  }
}
