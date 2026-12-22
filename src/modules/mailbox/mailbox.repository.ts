import { Pool } from 'pg';
import { EmailProtocol, ProviderAuthType } from '../../config/constants';
import { MailboxRecord, MailboxStatus } from './mailbox.types';

export interface CreateMailboxRepoData {
  id: string;
  userId: string;
  providerSlug: string;
  emailAddress: string;
  displayName: string | null;
  label: string | null;
  incomingProtocol: EmailProtocol;
  authType: ProviderAuthType;
  credentialCipher: string;
  credentialIv: string;
  credentialTag: string;
  keyVersion: string;
  status: MailboxStatus;
}

export interface UpdateMailboxRepoData {
  displayName?: string | null;
  label?: string | null;
  credentialCipher?: string;
  credentialIv?: string;
  credentialTag?: string;
  keyVersion?: string;
  status?: MailboxStatus;
  lastError?: string | null;
}

export interface IMailboxRepository {
  create(data: CreateMailboxRepoData): Promise<MailboxRecord>;
  findById(id: string): Promise<MailboxRecord | null>;
  findByIdAndUserId(id: string, userId: string): Promise<MailboxRecord | null>;
  findByUserId(userId: string): Promise<MailboxRecord[]>;
  countByUserId(userId: string): Promise<number>;
  findByUserAndEmail(userId: string, emailAddress: string): Promise<MailboxRecord | null>;
  update(id: string, userId: string, data: UpdateMailboxRepoData): Promise<MailboxRecord | null>;
  updateStatus(id: string, status: MailboxStatus, lastError: string | null): Promise<MailboxRecord | null>;
  updateLastSyncAt(id: string): Promise<MailboxRecord | null>;
  deleteByIdAndUserId(id: string, userId: string): Promise<boolean>;
  findVerified(): Promise<MailboxRecord[]>;
}

interface MailboxRow {
  id: string;
  user_id: string;
  provider_slug: string;
  email_address: string;
  display_name: string | null;
  label: string | null;
  incoming_protocol: EmailProtocol;
  auth_type: ProviderAuthType;
  credential_cipher: string;
  credential_iv: string;
  credential_tag: string;
  key_version: string;
  status: MailboxStatus;
  last_sync_at: Date | null;
  last_error: string | null;
  created_at: Date;
  updated_at: Date;
}

const MAILBOX_COLUMNS = `
  id, user_id, provider_slug, email_address, display_name, label,
  incoming_protocol, auth_type,
  credential_cipher, credential_iv, credential_tag, key_version,
  status, last_sync_at, last_error, created_at, updated_at
`;

function mapMailboxRow(row: MailboxRow): MailboxRecord {
  return {
    id: row.id,
    userId: row.user_id,
    providerSlug: row.provider_slug,
    emailAddress: row.email_address,
    displayName: row.display_name,
    label: row.label,
    incomingProtocol: row.incoming_protocol,
    authType: row.auth_type,
    credentialCipher: row.credential_cipher,
    credentialIv: row.credential_iv,
    credentialTag: row.credential_tag,
    keyVersion: row.key_version,
    status: row.status,
    lastSyncAt: row.last_sync_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class PgMailboxRepository implements IMailboxRepository {
  constructor(private readonly pool: Pool) {}

  async create(data: CreateMailboxRepoData): Promise<MailboxRecord> {
    const result = await this.pool.query<MailboxRow>(
      `INSERT INTO mailboxes (
        id, user_id, provider_slug, email_address, display_name, label,
        incoming_protocol, auth_type,
        credential_cipher, credential_iv, credential_tag, key_version,
        status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7::email_protocol, $8::provider_auth_type, $9, $10, $11, $12, $13::mailbox_status)
      RETURNING ${MAILBOX_COLUMNS}`,
      [
        data.id,
        data.userId,
        data.providerSlug,
        data.emailAddress,
        data.displayName,
        data.label,
        data.incomingProtocol,
        data.authType,
        data.credentialCipher,
        data.credentialIv,
        data.credentialTag,
        data.keyVersion,
        data.status,
      ],
    );
    return mapMailboxRow(result.rows[0]);
  }

  async findById(id: string): Promise<MailboxRecord | null> {
    const result = await this.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes WHERE id = $1`,
      [id],
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async findByIdAndUserId(id: string, userId: string): Promise<MailboxRecord | null> {
    const result = await this.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async findByUserId(userId: string): Promise<MailboxRecord[]> {
    const result = await this.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId],
    );
    return result.rows.map(mapMailboxRow);
  }

  async countByUserId(userId: string): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM mailboxes WHERE user_id = $1`,
      [userId],
    );
    return parseInt(result.rows[0]?.count ?? '0', 10);
  }

  async findByUserAndEmail(userId: string, emailAddress: string): Promise<MailboxRecord | null> {
    const result = await this.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes WHERE user_id = $1 AND email_address = $2`,
      [userId, emailAddress],
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async update(
    id: string,
    userId: string,
    data: UpdateMailboxRepoData,
  ): Promise<MailboxRecord | null> {
    const setClauses: string[] = [];
    const params: unknown[] = [];

    const pushField = (column: string, value: unknown, cast?: string): void => {
      params.push(value);
      setClauses.push(`${column} = $${params.length}${cast ? `::${cast}` : ''}`);
    };

    if (data.displayName !== undefined) pushField('display_name', data.displayName);
    if (data.label !== undefined) pushField('label', data.label);
    if (data.credentialCipher !== undefined) pushField('credential_cipher', data.credentialCipher);
    if (data.credentialIv !== undefined) pushField('credential_iv', data.credentialIv);
    if (data.credentialTag !== undefined) pushField('credential_tag', data.credentialTag);
    if (data.keyVersion !== undefined) pushField('key_version', data.keyVersion);
    if (data.status !== undefined) pushField('status', data.status, 'mailbox_status');
    if (data.lastError !== undefined) pushField('last_error', data.lastError);

    if (setClauses.length === 0) {
      return this.findByIdAndUserId(id, userId);
    }

    setClauses.push('updated_at = NOW()');
    params.push(id, userId);

    const result = await this.pool.query<MailboxRow>(
      `UPDATE mailboxes
       SET ${setClauses.join(', ')}
       WHERE id = $${params.length - 1} AND user_id = $${params.length}
       RETURNING ${MAILBOX_COLUMNS}`,
      params,
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async updateStatus(
    id: string,
    status: MailboxStatus,
    lastError: string | null,
  ): Promise<MailboxRecord | null> {
    const result = await this.pool.query<MailboxRow>(
      `UPDATE mailboxes
       SET status = $1::mailbox_status, last_error = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING ${MAILBOX_COLUMNS}`,
      [status, lastError, id],
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async updateLastSyncAt(id: string): Promise<MailboxRecord | null> {
    const result = await this.pool.query<MailboxRow>(
      `UPDATE mailboxes
       SET last_sync_at = NOW(), last_error = NULL, updated_at = NOW()
       WHERE id = $1
       RETURNING ${MAILBOX_COLUMNS}`,
      [id],
    );
    return result.rows[0] ? mapMailboxRow(result.rows[0]) : null;
  }

  async deleteByIdAndUserId(id: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM mailboxes WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async findVerified(): Promise<MailboxRecord[]> {
    const result = await this.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM mailboxes WHERE status = $1::mailbox_status ORDER BY created_at ASC`,
      [MailboxStatus.VERIFIED],
    );
    return result.rows.map(mapMailboxRow);
  }
}
