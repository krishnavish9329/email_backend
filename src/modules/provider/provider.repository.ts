import { Pool, QueryResultRow } from 'pg';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  EmailProtocol,
  ProviderAuthType,
  SecurityProtocol,
} from '../../config/constants';
import {
  CreateProviderInput,
  ProviderRecord,
  UpdateProviderInput,
} from './provider.types';

export interface IProviderRepository {
  findActive(): Promise<ProviderRecord[]>;
  findBySlug(slug: string): Promise<ProviderRecord | null>;
  findById(id: string): Promise<ProviderRecord | null>;
  findActiveByDomain(domain: string): Promise<ProviderRecord | null>;
  create(input: CreateProviderInput): Promise<ProviderRecord>;
  update(id: string, input: UpdateProviderInput): Promise<ProviderRecord | null>;
  softDelete(id: string): Promise<ProviderRecord | null>;
}

function parsePgArray<T extends string>(raw: unknown): T[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item) as T);
  }
  if (typeof raw === 'string' && raw.startsWith('{') && raw.endsWith('}')) {
    return raw
      .slice(1, -1)
      .split(',')
      .filter(Boolean)
      .map((item) => item.trim() as T);
  }
  return [];
}

function mapProviderRow(row: QueryResultRow): ProviderRecord {
  return {
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    isActive: Boolean(row.is_active),
    logoUrl: (row.logo_url as string | null) ?? null,
    helpUrl: (row.help_url as string | null) ?? null,
    authType: row.auth_type as ProviderAuthType,
    supportedProtocols: parsePgArray<EmailProtocol>(row.supported_protocols),
    imapHost: (row.imap_host as string | null) ?? null,
    imapPort: row.imap_port !== null && row.imap_port !== undefined ? Number(row.imap_port) : null,
    imapSecurity: (row.imap_security as SecurityProtocol | null) ?? null,
    smtpHost: row.smtp_host as string,
    smtpPort: Number(row.smtp_port),
    smtpSecurity: row.smtp_security as SecurityProtocol,
    pop3Host: (row.pop3_host as string | null) ?? null,
    pop3Port: row.pop3_port !== null && row.pop3_port !== undefined ? Number(row.pop3_port) : null,
    pop3Security: (row.pop3_security as SecurityProtocol | null) ?? null,
    domains: parsePgArray<string>(row.domains),
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date),
  };
}

export class PgProviderRepository implements IProviderRepository {
  constructor(private readonly pool: Pool) {}

  async findActive(): Promise<ProviderRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM providers WHERE is_active = TRUE ORDER BY name ASC',
    );
    return result.rows.map(mapProviderRow);
  }

  async findBySlug(slug: string): Promise<ProviderRecord | null> {
    const result = await this.pool.query('SELECT * FROM providers WHERE slug = $1', [slug]);
    return result.rows[0] ? mapProviderRow(result.rows[0]) : null;
  }

  async findById(id: string): Promise<ProviderRecord | null> {
    const result = await this.pool.query('SELECT * FROM providers WHERE id = $1', [id]);
    return result.rows[0] ? mapProviderRow(result.rows[0]) : null;
  }

  async findActiveByDomain(domain: string): Promise<ProviderRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM providers WHERE is_active = TRUE AND $1 = ANY(domains) LIMIT 1',
      [domain],
    );
    return result.rows[0] ? mapProviderRow(result.rows[0]) : null;
  }

  async create(input: CreateProviderInput): Promise<ProviderRecord> {
    try {
      const result = await this.pool.query(
        `INSERT INTO providers (
          slug, name, is_active, logo_url, help_url, auth_type, supported_protocols,
          imap_host, imap_port, imap_security,
          smtp_host, smtp_port, smtp_security,
          pop3_host, pop3_port, pop3_security,
          domains
        )
        VALUES (
          $1, $2, $3, $4, $5, $6::provider_auth_type, $7::email_protocol[],
          $8, $9, $10::security_protocol,
          $11, $12, $13::security_protocol,
          $14, $15, $16::security_protocol,
          $17::text[]
        )
        RETURNING *`,
        [
          input.slug,
          input.name,
          input.isActive ?? true,
          input.logoUrl ?? null,
          input.helpUrl ?? null,
          input.authType,
          input.supportedProtocols,
          input.imapHost ?? null,
          input.imapPort ?? null,
          input.imapSecurity ?? null,
          input.smtpHost,
          input.smtpPort,
          input.smtpSecurity,
          input.pop3Host ?? null,
          input.pop3Port ?? null,
          input.pop3Security ?? null,
          input.domains,
        ],
      );
      return mapProviderRow(result.rows[0]);
    } catch (err: unknown) {
      const pgErr = err as { code?: string };
      if (pgErr.code === '23505') {
        throw AppError.conflict(
          'Provider with this slug already exists',
          ErrorCode.PROVIDER_ALREADY_EXISTS,
        );
      }
      throw err;
    }
  }

  async update(id: string, input: UpdateProviderInput): Promise<ProviderRecord | null> {
    const setClauses: string[] = [];
    const values: unknown[] = [];

    const addClause = (column: string, value: unknown, cast?: string): void => {
      values.push(value);
      const placeholder = `$${values.length}${cast ? `::${cast}` : ''}`;
      setClauses.push(`${column} = ${placeholder}`);
    };

    if (input.name !== undefined) addClause('name', input.name);
    if (input.isActive !== undefined) addClause('is_active', input.isActive);
    if (input.logoUrl !== undefined) addClause('logo_url', input.logoUrl);
    if (input.helpUrl !== undefined) addClause('help_url', input.helpUrl);
    if (input.authType !== undefined) addClause('auth_type', input.authType, 'provider_auth_type');
    if (input.supportedProtocols !== undefined) {
      addClause('supported_protocols', input.supportedProtocols, 'email_protocol[]');
    }
    if (input.imapHost !== undefined) addClause('imap_host', input.imapHost);
    if (input.imapPort !== undefined) addClause('imap_port', input.imapPort);
    if (input.imapSecurity !== undefined) {
      addClause('imap_security', input.imapSecurity, 'security_protocol');
    }
    if (input.smtpHost !== undefined) addClause('smtp_host', input.smtpHost);
    if (input.smtpPort !== undefined) addClause('smtp_port', input.smtpPort);
    if (input.smtpSecurity !== undefined) {
      addClause('smtp_security', input.smtpSecurity, 'security_protocol');
    }
    if (input.pop3Host !== undefined) addClause('pop3_host', input.pop3Host);
    if (input.pop3Port !== undefined) addClause('pop3_port', input.pop3Port);
    if (input.pop3Security !== undefined) {
      addClause('pop3_security', input.pop3Security, 'security_protocol');
    }
    if (input.domains !== undefined) addClause('domains', input.domains, 'text[]');

    if (setClauses.length === 0) {
      return this.findById(id);
    }

    setClauses.push('updated_at = NOW()');
    values.push(id);

    const result = await this.pool.query(
      `UPDATE providers SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values,
    );
    return result.rows[0] ? mapProviderRow(result.rows[0]) : null;
  }

  async softDelete(id: string): Promise<ProviderRecord | null> {
    const result = await this.pool.query(
      'UPDATE providers SET is_active = FALSE, updated_at = NOW() WHERE id = $1 RETURNING *',
      [id],
    );
    return result.rows[0] ? mapProviderRow(result.rows[0]) : null;
  }
}
