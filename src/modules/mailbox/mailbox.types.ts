import { EmailProtocol, ProviderAuthType } from '../../config/constants';

export enum MailboxStatus {
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  FAILED = 'FAILED',
  DISABLED = 'DISABLED',
}

export interface MailboxRecord {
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
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeMailboxDto {
  id: string;
  userId: string;
  providerSlug: string;
  emailAddress: string;
  displayName: string | null;
  label: string | null;
  incomingProtocol: EmailProtocol;
  authType: ProviderAuthType;
  status: MailboxStatus;
  lastSyncAt: Date | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateMailboxInput {
  providerSlug: string;
  emailAddress: string;
  appPassword: string;
  displayName?: string | null;
  label?: string | null;
  incomingProtocol?: EmailProtocol;
  authType?: ProviderAuthType;
}

export interface UpdateMailboxInput {
  displayName?: string | null;
  label?: string | null;
  appPassword?: string;
}

export interface DecryptedMailboxCredentials {
  mailboxId: string;
  userId: string;
  providerSlug: string;
  emailAddress: string;
  incomingProtocol: EmailProtocol;
  authType: ProviderAuthType;
  password: string;
}
