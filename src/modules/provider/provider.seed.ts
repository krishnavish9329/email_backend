import { Pool } from 'pg';
import { logger } from '../../common/logger/logger';
import {
  EmailProtocol,
  ProviderAuthType,
  SecurityProtocol,
} from '../../config/constants';

export interface ProviderSeedEntry {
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
}

export const DEFAULT_PROVIDERS: readonly ProviderSeedEntry[] = [
  {
    slug: 'gmail',
    name: 'Gmail',
    isActive: true,
    logoUrl: null,
    helpUrl: 'https://support.google.com/mail/answer/7126229',
    authType: ProviderAuthType.APP_PASSWORD,
    supportedProtocols: [EmailProtocol.IMAP],
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecurity: SecurityProtocol.SSL,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    smtpSecurity: SecurityProtocol.SSL,
    pop3Host: 'pop.gmail.com',
    pop3Port: 995,
    pop3Security: SecurityProtocol.SSL,
    domains: ['gmail.com', 'googlemail.com'],
  },
];

const SEED_PROVIDER_SQL = `
INSERT INTO providers (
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
ON CONFLICT (slug) DO NOTHING
`;

/**
 * Idempotently seeds default email providers (currently Gmail only).
 */
export async function seedProviders(pool: Pick<Pool, 'query'>): Promise<void> {
  for (const entry of DEFAULT_PROVIDERS) {
    await pool.query(SEED_PROVIDER_SQL, [
      entry.slug,
      entry.name,
      entry.isActive,
      entry.logoUrl,
      entry.helpUrl,
      entry.authType,
      entry.supportedProtocols,
      entry.imapHost,
      entry.imapPort,
      entry.imapSecurity,
      entry.smtpHost,
      entry.smtpPort,
      entry.smtpSecurity,
      entry.pop3Host,
      entry.pop3Port,
      entry.pop3Security,
      entry.domains,
    ]);
  }
  logger.info('Default providers verified/seeded');
}
