import { Pool, QueryResultRow } from 'pg';
import { RegistrationStatusEnum, Role } from '../../config/constants';
import { RegistrationRecord, UserRecord } from './auth.types';

export interface CreateRegistrationData {
  username: string;
  email: string;
  mobile: string;
  linkTokenHash: string;
  linkExpiresAt: Date;
}

export interface UpdateProfileAndOtpData {
  firstName: string;
  middleName?: string;
  lastName: string;
  otpHash: string;
  otpExpiresAt: Date;
  otpSentAt: Date;
}

export interface CompleteRegistrationUserData {
  username: string;
  email: string;
  mobile: string;
  firstName: string;
  middleName?: string;
  lastName: string;
  passwordHash: string;
  roles?: Role[];
}

export interface IRegisterRepository {
  findExistingUser(username: string, email: string, mobile: string): Promise<UserRecord | null>;
  createRegistration(data: CreateRegistrationData): Promise<RegistrationRecord>;
  findByLinkTokenHash(linkTokenHash: string): Promise<RegistrationRecord | null>;
  findLatestPendingByEmail(email: string): Promise<RegistrationRecord | null>;
  updateLinkToken(id: string, linkTokenHash: string, linkExpiresAt: Date): Promise<RegistrationRecord>;
  markLinkVerified(id: string): Promise<RegistrationRecord>;
  saveProfileAndOtp(id: string, data: UpdateProfileAndOtpData): Promise<RegistrationRecord>;
  incrementOtpAttempts(id: string): Promise<RegistrationRecord>;
  markOtpVerified(id: string): Promise<RegistrationRecord>;
  completeRegistrationTransaction(
    registrationId: string,
    userData: CompleteRegistrationUserData,
  ): Promise<UserRecord>;
}

function parseRoles(raw: unknown): Role[] {
  if (Array.isArray(raw)) {
    return raw.map((r) => r as Role);
  }
  if (typeof raw === 'string' && raw.startsWith('{') && raw.endsWith('}')) {
    return raw
      .slice(1, -1)
      .split(',')
      .filter(Boolean)
      .map((r) => r.trim() as Role);
  }
  return [Role.USER];
}

function mapRegistrationRow(row: QueryResultRow): RegistrationRecord {
  return {
    id: row.id as string,
    username: row.username as string,
    email: row.email as string,
    mobile: row.mobile as string,
    firstName: (row.first_name as string | null) ?? null,
    middleName: (row.middle_name as string | null) ?? null,
    lastName: (row.last_name as string | null) ?? null,
    status: row.status as RegistrationStatusEnum,
    linkTokenHash: row.link_token_hash as string,
    linkExpiresAt: new Date(row.link_expires_at as string | Date),
    otpHash: (row.otp_hash as string | null) ?? null,
    otpExpiresAt: row.otp_expires_at ? new Date(row.otp_expires_at as string | Date) : null,
    otpAttempts: Number(row.otp_attempts),
    otpSentAt: row.otp_sent_at ? new Date(row.otp_sent_at as string | Date) : null,
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date),
  };
}

function mapUserRow(row: QueryResultRow): UserRecord {
  return {
    id: row.id as string,
    username: row.username as string,
    email: row.email as string,
    mobile: row.mobile as string,
    firstName: row.first_name as string,
    middleName: (row.middle_name as string | null) ?? null,
    lastName: row.last_name as string,
    passwordHash: row.password_hash as string,
    roles: parseRoles(row.roles),
    isVerified: Boolean(row.is_verified),
    requireOtp: Boolean(row.require_otp),
    loginOtpHash: (row.login_otp_hash as string | null) ?? null,
    loginOtpExpiresAt: row.login_otp_expires_at
      ? new Date(row.login_otp_expires_at as string | Date)
      : null,
    loginOtpAttempts: Number(row.login_otp_attempts),
    failedLoginAttempts: Number(row.failed_login_attempts),
    lockedUntil: row.locked_until ? new Date(row.locked_until as string | Date) : null,
    expiresAt: row.expires_at ? new Date(row.expires_at as string | Date) : null,
    createdAt: new Date(row.created_at as string | Date),
    updatedAt: new Date(row.updated_at as string | Date),
  };
}

export class PgRegisterRepository implements IRegisterRepository {
  constructor(private readonly pool: Pool) {}

  async findExistingUser(
    username: string,
    email: string,
    mobile: string,
  ): Promise<UserRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM users WHERE username = $1 OR email = $2 OR mobile = $3 LIMIT 1`,
      [username, email, mobile],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async createRegistration(data: CreateRegistrationData): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `INSERT INTO registrations (username, email, mobile, link_token_hash, link_expires_at, status)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        data.username,
        data.email,
        data.mobile,
        data.linkTokenHash,
        data.linkExpiresAt,
        RegistrationStatusEnum.PENDING,
      ],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async findByLinkTokenHash(linkTokenHash: string): Promise<RegistrationRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM registrations WHERE link_token_hash = $1 LIMIT 1`,
      [linkTokenHash],
    );
    return result.rows[0] ? mapRegistrationRow(result.rows[0]) : null;
  }

  async findLatestPendingByEmail(email: string): Promise<RegistrationRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM registrations
       WHERE email = $1 AND status <> $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [email, RegistrationStatusEnum.COMPLETED],
    );
    return result.rows[0] ? mapRegistrationRow(result.rows[0]) : null;
  }

  async updateLinkToken(
    id: string,
    linkTokenHash: string,
    linkExpiresAt: Date,
  ): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `UPDATE registrations
       SET link_token_hash = $1, link_expires_at = $2, updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [linkTokenHash, linkExpiresAt, id],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async markLinkVerified(id: string): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `UPDATE registrations
       SET status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [RegistrationStatusEnum.LINK_VERIFIED, id],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async saveProfileAndOtp(
    id: string,
    data: UpdateProfileAndOtpData,
  ): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `UPDATE registrations
       SET first_name = $1,
           middle_name = $2,
           last_name = $3,
           otp_hash = $4,
           otp_expires_at = $5,
           otp_sent_at = $6,
           otp_attempts = 0,
           status = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        data.firstName,
        data.middleName ?? null,
        data.lastName,
        data.otpHash,
        data.otpExpiresAt,
        data.otpSentAt,
        RegistrationStatusEnum.OTP_SENT,
        id,
      ],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async incrementOtpAttempts(id: string): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `UPDATE registrations
       SET otp_attempts = otp_attempts + 1, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async markOtpVerified(id: string): Promise<RegistrationRecord> {
    const result = await this.pool.query(
      `UPDATE registrations
       SET status = $1, otp_hash = NULL, otp_expires_at = NULL, updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [RegistrationStatusEnum.OTP_VERIFIED, id],
    );
    return mapRegistrationRow(result.rows[0]);
  }

  async completeRegistrationTransaction(
    registrationId: string,
    userData: CompleteRegistrationUserData,
  ): Promise<UserRecord> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const userResult = await client.query(
        `INSERT INTO users (
           username, email, mobile, first_name, middle_name, last_name,
           password_hash, roles, is_verified
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::user_role[], TRUE)
         RETURNING *`,
        [
          userData.username,
          userData.email,
          userData.mobile,
          userData.firstName,
          userData.middleName ?? null,
          userData.lastName,
          userData.passwordHash,
          userData.roles ?? [Role.USER],
        ],
      );

      await client.query(
        `UPDATE registrations
         SET status = $1, updated_at = NOW()
         WHERE id = $2`,
        [RegistrationStatusEnum.COMPLETED, registrationId],
      );

      await client.query('COMMIT');
      return mapUserRow(userResult.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}
