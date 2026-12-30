import { Pool, PoolClient } from 'pg';
import {
  AttachmentRecord,
  EmailAddress,
  EmailCursor,
  EmailListItemDto,
  EmailRecord,
  FolderCountDto,
  SaveEmailResult,
  SaveManyEmailsResult,
  SaveParsedEmailInput,
  UpdateEmailFlagsInput,
} from './email.types';

export interface ListEmailsRepoOptions {
  limit: number;
  cursor?: EmailCursor;
  folder: string;
  unread?: boolean;
  q?: string;
}

export interface ListEmailsRepoResult {
  items: EmailListItemDto[];
  hasMore: boolean;
}

export interface IEmailRepository {
  saveIdempotent(input: SaveParsedEmailInput): Promise<SaveEmailResult>;
  saveManyIdempotent(inputs: SaveParsedEmailInput[]): Promise<SaveManyEmailsResult>;
  listByMailbox(mailboxId: string, options: ListEmailsRepoOptions): Promise<ListEmailsRepoResult>;
  findById(id: string): Promise<EmailRecord | null>;
  findAttachmentsByEmailId(emailId: string): Promise<AttachmentRecord[]>;
  updateFlags(id: string, input: UpdateEmailFlagsInput): Promise<EmailListItemDto | null>;
  softDelete(id: string): Promise<boolean>;
  getFolderCounts(mailboxId: string): Promise<FolderCountDto[]>;
  getMaxUid(mailboxId: string, folder: string): Promise<number>;
}

interface EmailListRow {
  id: string;
  mailbox_id: string;
  folder: string;
  uid: number;
  message_id: string;
  from_name: string;
  from_address: string;
  to_addresses: EmailAddress[];
  cc_addresses: EmailAddress[];
  subject: string;
  snippet: string;
  date: Date;
  is_read: boolean;
  is_starred: boolean;
  has_attachments: boolean;
  created_at: Date;
}

interface EmailFullRow extends EmailListRow {
  body_text: string;
  body_html: string;
  is_deleted: boolean;
}

interface AttachmentRow {
  id: string;
  email_id: string;
  filename: string;
  mime_type: string;
  size: number;
  part_id: string;
  content_id: string | null;
}

const EMAIL_LIST_COLUMNS = `
  id, mailbox_id, folder, uid, message_id,
  from_name, from_address, to_addresses, cc_addresses,
  subject, snippet, date, is_read, is_starred, has_attachments, created_at
`;

const EMAIL_FULL_COLUMNS = `
  ${EMAIL_LIST_COLUMNS}, body_text, body_html, is_deleted
`;

function mapEmailListRow(row: EmailListRow): EmailListItemDto {
  return {
    id: row.id,
    mailboxId: row.mailbox_id,
    folder: row.folder,
    uid: row.uid,
    messageId: row.message_id,
    fromName: row.from_name,
    fromAddress: row.from_address,
    toAddresses: row.to_addresses ?? [],
    ccAddresses: row.cc_addresses ?? [],
    subject: row.subject,
    snippet: row.snippet,
    date: row.date,
    isRead: row.is_read,
    isStarred: row.is_starred,
    hasAttachments: row.has_attachments,
    createdAt: row.created_at,
  };
}

function mapEmailFullRow(row: EmailFullRow): EmailRecord {
  return {
    ...mapEmailListRow(row),
    bodyText: row.body_text,
    bodyHtml: row.body_html,
    isDeleted: row.is_deleted,
  };
}

function mapAttachmentRow(row: AttachmentRow): AttachmentRecord {
  return {
    id: row.id,
    emailId: row.email_id,
    filename: row.filename,
    mimeType: row.mime_type,
    size: row.size,
    partId: row.part_id,
    contentId: row.content_id,
  };
}

export class PgEmailRepository implements IEmailRepository {
  constructor(private readonly pool: Pool) {}

  private async insertOneWithClient(
    client: PoolClient,
    input: SaveParsedEmailInput,
  ): Promise<SaveEmailResult> {
    const attachments = input.attachments ?? [];
    const hasAttachments = attachments.length > 0;

    const result = await client.query<{ id: string }>(
      `INSERT INTO emails (
        mailbox_id, folder, uid, message_id,
        from_name, from_address, to_addresses, cc_addresses,
        subject, snippet, body_text, body_html,
        date, is_read, is_starred, has_attachments
      )
      VALUES (
        $1, $2, $3, $4,
        $5, $6, $7::jsonb, $8::jsonb,
        $9, $10, $11, $12,
        $13, $14, $15, $16
      )
      ON CONFLICT (mailbox_id, folder, uid) DO NOTHING
      RETURNING id`,
      [
        input.mailboxId,
        input.folder,
        input.uid,
        input.messageId,
        input.fromName,
        input.fromAddress,
        JSON.stringify(input.toAddresses),
        JSON.stringify(input.ccAddresses),
        input.subject,
        input.snippet,
        input.bodyText,
        input.bodyHtml,
        input.date,
        input.isRead ?? false,
        input.isStarred ?? false,
        hasAttachments,
      ],
    );

    if (result.rows.length === 0) {
      return { inserted: false, emailId: null };
    }

    const emailId = result.rows[0].id;
    for (const att of attachments) {
      await client.query(
        `INSERT INTO attachments (email_id, filename, mime_type, size, part_id, content_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [emailId, att.filename, att.mimeType, att.size, att.partId, att.contentId ?? null],
      );
    }

    return { inserted: true, emailId };
  }

  async saveIdempotent(input: SaveParsedEmailInput): Promise<SaveEmailResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await this.insertOneWithClient(client, input);
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async saveManyIdempotent(inputs: SaveParsedEmailInput[]): Promise<SaveManyEmailsResult> {
    if (inputs.length === 0) {
      return { insertedCount: 0, skippedCount: 0 };
    }

    const client = await this.pool.connect();
    let insertedCount = 0;
    let skippedCount = 0;

    try {
      await client.query('BEGIN');
      for (const input of inputs) {
        const res = await this.insertOneWithClient(client, input);
        if (res.inserted) {
          insertedCount += 1;
        } else {
          skippedCount += 1;
        }
      }
      await client.query('COMMIT');
      return { insertedCount, skippedCount };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async listByMailbox(
    mailboxId: string,
    options: ListEmailsRepoOptions,
  ): Promise<ListEmailsRepoResult> {
    const conditions: string[] = ['mailbox_id = $1', 'folder = $2', 'is_deleted = FALSE'];
    const params: unknown[] = [mailboxId, options.folder];

    if (options.unread === true) {
      conditions.push('is_read = FALSE');
    } else if (options.unread === false) {
      conditions.push('is_read = TRUE');
    }

    if (options.q) {
      params.push(`%${options.q}%`);
      const idx = params.length;
      conditions.push(
        `(subject ILIKE $${idx} OR from_name ILIKE $${idx} OR from_address ILIKE $${idx} OR snippet ILIKE $${idx})`,
      );
    }

    if (options.cursor) {
      params.push(options.cursor.date, options.cursor.id);
      const dateIdx = params.length - 1;
      const idIdx = params.length;
      conditions.push(`(date < $${dateIdx} OR (date = $${dateIdx} AND id < $${idIdx}))`);
    }

    params.push(options.limit + 1);
    const limitIdx = params.length;

    const result = await this.pool.query<EmailListRow>(
      `SELECT ${EMAIL_LIST_COLUMNS}
       FROM emails
       WHERE ${conditions.join(' AND ')}
       ORDER BY date DESC, id DESC
       LIMIT $${limitIdx}`,
      params,
    );

    const hasMore = result.rows.length > options.limit;
    const rows = hasMore ? result.rows.slice(0, options.limit) : result.rows;

    return {
      items: rows.map(mapEmailListRow),
      hasMore,
    };
  }

  async findById(id: string): Promise<EmailRecord | null> {
    const result = await this.pool.query<EmailFullRow>(
      `SELECT ${EMAIL_FULL_COLUMNS}
       FROM emails
       WHERE id = $1 AND is_deleted = FALSE`,
      [id],
    );
    return result.rows[0] ? mapEmailFullRow(result.rows[0]) : null;
  }

  async findAttachmentsByEmailId(emailId: string): Promise<AttachmentRecord[]> {
    const result = await this.pool.query<AttachmentRow>(
      `SELECT id, email_id, filename, mime_type, size, part_id, content_id
       FROM attachments
       WHERE email_id = $1`,
      [emailId],
    );
    return result.rows.map(mapAttachmentRow);
  }

  async updateFlags(id: string, input: UpdateEmailFlagsInput): Promise<EmailListItemDto | null> {
    const setClauses: string[] = [];
    const params: unknown[] = [];

    if (input.isRead !== undefined) {
      params.push(input.isRead);
      setClauses.push(`is_read = $${params.length}`);
    }
    if (input.isStarred !== undefined) {
      params.push(input.isStarred);
      setClauses.push(`is_starred = $${params.length}`);
    }

    if (setClauses.length === 0) {
      const existing = await this.findById(id);
      return existing ? mapEmailListRow(existing as unknown as EmailListRow) : null;
    }

    params.push(id);
    const result = await this.pool.query<EmailListRow>(
      `UPDATE emails
       SET ${setClauses.join(', ')}
       WHERE id = $${params.length} AND is_deleted = FALSE
       RETURNING ${EMAIL_LIST_COLUMNS}`,
      params,
    );

    return result.rows[0] ? mapEmailListRow(result.rows[0]) : null;
  }

  async softDelete(id: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE emails
       SET is_deleted = TRUE
       WHERE id = $1 AND is_deleted = FALSE`,
      [id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async getFolderCounts(mailboxId: string): Promise<FolderCountDto[]> {
    const result = await this.pool.query<{
      folder: string;
      total: number;
      unread: number;
      read: number;
    }>(
      `SELECT
         folder,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE is_read = FALSE)::int AS unread,
         COUNT(*) FILTER (WHERE is_read = TRUE)::int AS read
       FROM emails
       WHERE mailbox_id = $1 AND is_deleted = FALSE
       GROUP BY folder
       ORDER BY folder ASC`,
      [mailboxId],
    );
    return result.rows;
  }

  async getMaxUid(mailboxId: string, folder: string): Promise<number> {
    const result = await this.pool.query<{ max_uid: number | null }>(
      `SELECT MAX(uid)::int AS max_uid
       FROM emails
       WHERE mailbox_id = $1 AND folder = $2 AND uid > 0`,
      [mailboxId, folder],
    );
    return result.rows[0]?.max_uid ?? 0;
  }
}
