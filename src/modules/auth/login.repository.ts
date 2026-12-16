import { Pool, QueryResultRow } from 'pg';
import { Role } from '../../config/constants';
import { RefreshTokenRecord, UserDeviceRecord, UserRecord } from './auth.types';

export interface CreateRefreshTokenData {
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
}

export interface ILoginRepository {
  findUserByUsername(username: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  updateLoginFailure(
    userId: string,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void>;
  resetLoginFailures(userId: string): Promise<void>;
  saveLoginOtp(userId: string, otpHash: string, otpExpiresAt: Date): Promise<void>;
  incrementLoginOtpAttempts(userId: string): Promise<void>;
  clearLoginOtp(userId: string): Promise<void>;
  findDevice(userId: string, ipAddress: string): Promise<UserDeviceRecord | null>;
  upsertDevice(
    userId: string,
    ipAddress: string,
    userAgent: string | null,
    isApproved: boolean,
  ): Promise<UserDeviceRecord>;
  approveDevice(userId: string, ipAddress: string): Promise<UserDeviceRecord>;
  touchDevice(deviceId: string): Promise<void>;
  createRefreshToken(data: CreateRefreshTokenData): Promise<RefreshTokenRecord>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshToken(id: string, replacedByTokenId?: string): Promise<void>;
  revokeTokenFamily(familyId: string): Promise<void>;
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

function mapDeviceRow(row: QueryResultRow): UserDeviceRecord {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    ipAddress: row.ip_address as string,
    userAgent: (row.user_agent as string | null) ?? null,
    isApproved: Boolean(row.is_approved),
    lastUsedAt: new Date(row.last_used_at as string | Date),
    createdAt: new Date(row.created_at as string | Date),
  };
}

function mapRefreshTokenRow(row: QueryResultRow): RefreshTokenRecord {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    tokenHash: row.token_hash as string,
    familyId: row.family_id as string,
    expiresAt: new Date(row.expires_at as string | Date),
    revokedAt: row.revoked_at ? new Date(row.revoked_at as string | Date) : null,
    replacedByTokenId: (row.replaced_by_token_id as string | null) ?? null,
    createdAt: new Date(row.created_at as string | Date),
  };
}

export class PgLoginRepository implements ILoginRepository {
  constructor(private readonly pool: Pool) {}

  async findUserByUsername(username: string): Promise<UserRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM users WHERE username = $1 LIMIT 1`,
      [username],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM users WHERE id = $1 LIMIT 1`,
      [userId],
    );
    return result.rows[0] ? mapUserRow(result.rows[0]) : null;
  }

  async updateLoginFailure(
    userId: string,
    failedLoginAttempts: number,
    lockedUntil: Date | null,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET failed_login_attempts = $1, locked_until = $2, updated_at = NOW()
       WHERE id = $3`,
      [failedLoginAttempts, lockedUntil, userId],
    );
  }

  async resetLoginFailures(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET failed_login_attempts = 0, locked_until = NULL, updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
  }

  async saveLoginOtp(userId: string, otpHash: string, otpExpiresAt: Date): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET login_otp_hash = $1, login_otp_expires_at = $2, login_otp_attempts = 0, updated_at = NOW()
       WHERE id = $3`,
      [otpHash, otpExpiresAt, userId],
    );
  }

  async incrementLoginOtpAttempts(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET login_otp_attempts = login_otp_attempts + 1, updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
  }

  async clearLoginOtp(userId: string): Promise<void> {
    await this.pool.query(
      `UPDATE users
       SET login_otp_hash = NULL,
           login_otp_expires_at = NULL,
           login_otp_attempts = 0,
           is_verified = TRUE,
           updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
  }

  async findDevice(userId: string, ipAddress: string): Promise<UserDeviceRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM user_devices WHERE user_id = $1 AND ip_address = $2 LIMIT 1`,
      [userId, ipAddress],
    );
    return result.rows[0] ? mapDeviceRow(result.rows[0]) : null;
  }

  async upsertDevice(
    userId: string,
    ipAddress: string,
    userAgent: string | null,
    isApproved: boolean,
  ): Promise<UserDeviceRecord> {
    const result = await this.pool.query(
      `INSERT INTO user_devices (user_id, ip_address, user_agent, is_approved)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, ip_address)
       DO UPDATE SET user_agent = EXCLUDED.user_agent, last_used_at = NOW()
       RETURNING *`,
      [userId, ipAddress, userAgent, isApproved],
    );
    return mapDeviceRow(result.rows[0]);
  }

  async approveDevice(userId: string, ipAddress: string): Promise<UserDeviceRecord> {
    const result = await this.pool.query(
      `INSERT INTO user_devices (user_id, ip_address, is_approved)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (user_id, ip_address)
       DO UPDATE SET is_approved = TRUE, last_used_at = NOW()
       RETURNING *`,
      [userId, ipAddress],
    );
    return mapDeviceRow(result.rows[0]);
  }

  async touchDevice(deviceId: string): Promise<void> {
    await this.pool.query(
      `UPDATE user_devices SET last_used_at = NOW() WHERE id = $1`,
      [deviceId],
    );
  }

  async createRefreshToken(data: CreateRefreshTokenData): Promise<RefreshTokenRecord> {
    const result = await this.pool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [data.userId, data.tokenHash, data.familyId, data.expiresAt],
    );
    return mapRefreshTokenRow(result.rows[0]);
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const result = await this.pool.query(
      `SELECT * FROM refresh_tokens WHERE token_hash = $1 LIMIT 1`,
      [tokenHash],
    );
    return result.rows[0] ? mapRefreshTokenRow(result.rows[0]) : null;
  }

  async revokeRefreshToken(id: string, replacedByTokenId?: string): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW(), replaced_by_token_id = $1
       WHERE id = $2`,
      [replacedByTokenId ?? null, id],
    );
  }

  async revokeTokenFamily(familyId: string): Promise<void> {
    await this.pool.query(
      `UPDATE refresh_tokens
       SET revoked_at = NOW()
       WHERE family_id = $1 AND revoked_at IS NULL`,
      [familyId],
    );
  }
}
