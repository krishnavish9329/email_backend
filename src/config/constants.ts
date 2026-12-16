export const BCRYPT_SALT_ROUNDS = 12;

export const REGISTRATION_LINK_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const REGISTRATION_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const REGISTRATION_OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const REGISTRATION_OTP_MAX_ATTEMPTS = 5;

export const LOGIN_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const LOGIN_OTP_MAX_ATTEMPTS = 5;
export const LOGIN_MAX_FAILED_ATTEMPTS = 5;
export const LOGIN_LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

export const REFRESH_TOKEN_COOKIE_NAME = 'refreshToken';
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const CUSTOM_INFO_HEADER = 'X-Custom-Info';
export const REQUEST_ID_HEADER = 'X-Request-Id';

export enum CustomInfoCode {
  DEVICE_APPROVAL_REQUIRED = '001',
  OTP_REQUIRED = '002',
  ACCOUNT_UNVERIFIED_OTP = '003',
  ACCOUNT_EXPIRED = '403',
}

export enum Role {
  USER = 'USER',
  ADMIN = 'ADMIN',
}

export enum RegistrationStatusEnum {
  PENDING = 'PENDING',
  LINK_VERIFIED = 'LINK_VERIFIED',
  OTP_SENT = 'OTP_SENT',
  OTP_VERIFIED = 'OTP_VERIFIED',
  COMPLETED = 'COMPLETED',
}

export enum ProviderAuthType {
  APP_PASSWORD = 'APP_PASSWORD',
  OAUTH2 = 'OAUTH2',
}

export enum EmailProtocol {
  IMAP = 'IMAP',
  POP3 = 'POP3',
}

export enum SecurityProtocol {
  SSL = 'SSL',
  TLS = 'TLS',
  STARTTLS = 'STARTTLS',
  NONE = 'NONE',
}

export const PROVIDER_REQUIRED_INPUTS: Record<ProviderAuthType, readonly string[]> = {
  [ProviderAuthType.APP_PASSWORD]: ['emailAddress', 'appPassword'],
  [ProviderAuthType.OAUTH2]: ['oauthCode'],
};

export const BODY_SIZE_LIMIT = '100kb';
