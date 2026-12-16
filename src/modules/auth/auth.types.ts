import { CustomInfoCode, RegistrationStatusEnum, Role } from '../../config/constants';

export interface RegistrationRecord {
  id: string;
  username: string;
  email: string;
  mobile: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  status: RegistrationStatusEnum;
  linkTokenHash: string;
  linkExpiresAt: Date;
  otpHash: string | null;
  otpExpiresAt: Date | null;
  otpAttempts: number;
  otpSentAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserRecord {
  id: string;
  username: string;
  email: string;
  mobile: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  passwordHash: string;
  roles: Role[];
  isVerified: boolean;
  requireOtp: boolean;
  loginOtpHash: string | null;
  loginOtpExpiresAt: Date | null;
  loginOtpAttempts: number;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  createdAt: Date;
}

export interface UserDeviceRecord {
  id: string;
  userId: string;
  ipAddress: string;
  userAgent: string | null;
  isApproved: boolean;
  lastUsedAt: Date;
  createdAt: Date;
}

export interface AccessTokenPayload {
  sub: string;
  username: string;
  roles: Role[];
  type: 'access';
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
  familyId: string;
  type: 'refresh';
}

export interface LoginResult {
  id: string;
  accessToken: string;
  refreshToken: string;
  username: string;
  roles: Role[];
}

export interface LoginChallengeErrorMeta {
  customInfo: CustomInfoCode;
}
