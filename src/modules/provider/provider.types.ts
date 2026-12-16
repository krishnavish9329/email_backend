import {
  EmailProtocol,
  ProviderAuthType,
  SecurityProtocol,
} from '../../config/constants';

export interface ProviderRecord {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
  logoUrl: string | null;
  helpUrl: string | null;
  authType: ProviderAuthType;
  supportedProtocols: EmailProtocol[];
  imapHost: string | null;
  imapPort: number | null;
  imapSecurity: SecurityProtocol | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SecurityProtocol;
  pop3Host: string | null;
  pop3Port: number | null;
  pop3Security: SecurityProtocol | null;
  domains: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface SafeProviderDto {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  helpUrl: string | null;
  authType: ProviderAuthType;
  supportedProtocols: EmailProtocol[];
  requiredInputs: readonly string[];
}

export interface ProtocolEndpointConfig {
  host: string;
  port: number;
  security: SecurityProtocol;
}

export interface ConnectionConfig {
  slug: string;
  name: string;
  authType: ProviderAuthType;
  protocol: EmailProtocol;
  incoming: ProtocolEndpointConfig;
  smtp: ProtocolEndpointConfig;
}

export interface CreateProviderInput {
  slug: string;
  name: string;
  isActive?: boolean;
  logoUrl?: string | null;
  helpUrl?: string | null;
  authType: ProviderAuthType;
  supportedProtocols: EmailProtocol[];
  imapHost?: string | null;
  imapPort?: number | null;
  imapSecurity?: SecurityProtocol | null;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: SecurityProtocol;
  pop3Host?: string | null;
  pop3Port?: number | null;
  pop3Security?: SecurityProtocol | null;
  domains: string[];
}

export interface UpdateProviderInput {
  name?: string;
  isActive?: boolean;
  logoUrl?: string | null;
  helpUrl?: string | null;
  authType?: ProviderAuthType;
  supportedProtocols?: EmailProtocol[];
  imapHost?: string | null;
  imapPort?: number | null;
  imapSecurity?: SecurityProtocol | null;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecurity?: SecurityProtocol;
  pop3Host?: string | null;
  pop3Port?: number | null;
  pop3Security?: SecurityProtocol | null;
  domains?: string[];
}
