import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { validatePublicHost } from '../../common/validators/host.validator';
import {
  EmailProtocol,
  PROVIDER_REQUIRED_INPUTS,
} from '../../config/constants';
import { IProviderRepository } from './provider.repository';
import {
  ConnectionConfig,
  CreateProviderInput,
  ProtocolEndpointConfig,
  ProviderRecord,
  SafeProviderDto,
  UpdateProviderInput,
} from './provider.types';

export type HostValidatorFn = (host: string) => Promise<string>;

function toSafeProviderDto(record: ProviderRecord): SafeProviderDto {
  return {
    id: record.id,
    slug: record.slug,
    name: record.name,
    logoUrl: record.logoUrl,
    helpUrl: record.helpUrl,
    authType: record.authType,
    supportedProtocols: record.supportedProtocols,
    requiredInputs: PROVIDER_REQUIRED_INPUTS[record.authType],
  };
}

function extractIncomingConfig(
  record: ProviderRecord,
  protocol: EmailProtocol,
): ProtocolEndpointConfig | null {
  if (protocol === EmailProtocol.IMAP) {
    if (record.imapHost && record.imapPort && record.imapSecurity) {
      return {
        host: record.imapHost,
        port: record.imapPort,
        security: record.imapSecurity,
      };
    }
    return null;
  }

  if (protocol === EmailProtocol.POP3) {
    if (record.pop3Host && record.pop3Port && record.pop3Security) {
      return {
        host: record.pop3Host,
        port: record.pop3Port,
        security: record.pop3Security,
      };
    }
    return null;
  }

  return null;
}

export class ProviderService {
  constructor(
    private readonly providerRepo: IProviderRepository,
    private readonly hostValidator: HostValidatorFn = (host) => validatePublicHost(host),
  ) {}

  async listActiveProviders(): Promise<SafeProviderDto[]> {
    const providers = await this.providerRepo.findActive();
    return providers.map(toSafeProviderDto);
  }

  async getProviderBySlug(slug: string): Promise<SafeProviderDto> {
    const provider = await this.providerRepo.findBySlug(slug.trim().toLowerCase());
    if (!provider || !provider.isActive) {
      throw AppError.notFound('Provider not found', ErrorCode.PROVIDER_NOT_FOUND);
    }
    return toSafeProviderDto(provider);
  }

  async resolveByEmail(email: string): Promise<SafeProviderDto> {
    const normalized = email.trim().toLowerCase();
    const atIndex = normalized.lastIndexOf('@');
    if (atIndex <= 0 || atIndex === normalized.length - 1) {
      throw AppError.badRequest('Invalid email address', ErrorCode.VALIDATION_ERROR);
    }

    const domain = normalized.slice(atIndex + 1);
    const provider = await this.providerRepo.findActiveByDomain(domain);
    if (!provider) {
      throw AppError.notFound(
        `No active provider found for domain "${domain}"`,
        ErrorCode.PROVIDER_NOT_FOUND,
      );
    }

    return toSafeProviderDto(provider);
  }

  async createProvider(input: CreateProviderInput): Promise<SafeProviderDto> {
    const slug = input.slug.trim().toLowerCase();
    const existing = await this.providerRepo.findBySlug(slug);
    if (existing) {
      throw AppError.conflict(
        'Provider with this slug already exists',
        ErrorCode.PROVIDER_ALREADY_EXISTS,
      );
    }

    const smtpHost = await this.hostValidator(input.smtpHost);
    const imapHost = input.imapHost ? await this.hostValidator(input.imapHost) : null;
    const pop3Host = input.pop3Host ? await this.hostValidator(input.pop3Host) : null;

    this.ensureProtocolConfigsComplete({
      supportedProtocols: input.supportedProtocols,
      imapHost,
      imapPort: input.imapPort ?? null,
      imapSecurity: input.imapSecurity ?? null,
      pop3Host,
      pop3Port: input.pop3Port ?? null,
      pop3Security: input.pop3Security ?? null,
    });

    const created = await this.providerRepo.create({
      ...input,
      slug,
      smtpHost,
      imapHost,
      pop3Host,
      domains: Array.from(new Set(input.domains.map((d) => d.trim().toLowerCase()))),
    });

    return toSafeProviderDto(created);
  }

  async updateProvider(id: string, input: UpdateProviderInput): Promise<SafeProviderDto> {
    const existing = await this.providerRepo.findById(id);
    if (!existing) {
      throw AppError.notFound('Provider not found', ErrorCode.PROVIDER_NOT_FOUND);
    }

    const sanitized: UpdateProviderInput = { ...input };
    if (input.smtpHost !== undefined) {
      sanitized.smtpHost = await this.hostValidator(input.smtpHost);
    }
    if (input.imapHost !== undefined) {
      sanitized.imapHost = input.imapHost ? await this.hostValidator(input.imapHost) : null;
    }
    if (input.pop3Host !== undefined) {
      sanitized.pop3Host = input.pop3Host ? await this.hostValidator(input.pop3Host) : null;
    }
    if (input.domains !== undefined) {
      sanitized.domains = Array.from(new Set(input.domains.map((d) => d.trim().toLowerCase())));
    }

    this.ensureProtocolConfigsComplete({
      supportedProtocols: sanitized.supportedProtocols ?? existing.supportedProtocols,
      imapHost: sanitized.imapHost !== undefined ? sanitized.imapHost : existing.imapHost,
      imapPort: sanitized.imapPort !== undefined ? sanitized.imapPort : existing.imapPort,
      imapSecurity:
        sanitized.imapSecurity !== undefined ? sanitized.imapSecurity : existing.imapSecurity,
      pop3Host: sanitized.pop3Host !== undefined ? sanitized.pop3Host : existing.pop3Host,
      pop3Port: sanitized.pop3Port !== undefined ? sanitized.pop3Port : existing.pop3Port,
      pop3Security:
        sanitized.pop3Security !== undefined ? sanitized.pop3Security : existing.pop3Security,
    });

    const updated = await this.providerRepo.update(id, sanitized);
    if (!updated) {
      throw AppError.notFound('Provider not found', ErrorCode.PROVIDER_NOT_FOUND);
    }
    return toSafeProviderDto(updated);
  }

  async deleteProvider(id: string): Promise<{ id: string; isActive: boolean }> {
    const updated = await this.providerRepo.softDelete(id);
    if (!updated) {
      throw AppError.notFound('Provider not found', ErrorCode.PROVIDER_NOT_FOUND);
    }
    return { id: updated.id, isActive: updated.isActive };
  }

  /**
   * Internal service method (never exposed via HTTP routes).
   * Returns full incoming + SMTP connection settings for other backend modules.
   */
  async getConnectionConfig(slug: string, protocol: EmailProtocol): Promise<ConnectionConfig> {
    const provider = await this.providerRepo.findBySlug(slug.trim().toLowerCase());
    if (!provider) {
      throw AppError.notFound('Provider not found', ErrorCode.PROVIDER_NOT_FOUND);
    }

    if (!provider.isActive) {
      throw AppError.badRequest(
        `Provider "${provider.slug}" is inactive`,
        ErrorCode.PROVIDER_INACTIVE,
      );
    }

    if (!provider.supportedProtocols.includes(protocol)) {
      throw AppError.badRequest(
        `Protocol "${protocol}" is not enabled for provider "${provider.slug}"`,
        ErrorCode.PROTOCOL_NOT_SUPPORTED,
      );
    }

    const incoming = extractIncomingConfig(provider, protocol);
    if (!incoming) {
      throw AppError.badRequest(
        `Protocol "${protocol}" settings are incomplete for provider "${provider.slug}"`,
        ErrorCode.PROTOCOL_NOT_SUPPORTED,
      );
    }

    return {
      slug: provider.slug,
      name: provider.name,
      authType: provider.authType,
      protocol,
      incoming,
      smtp: {
        host: provider.smtpHost,
        port: provider.smtpPort,
        security: provider.smtpSecurity,
      },
    };
  }

  private ensureProtocolConfigsComplete(config: {
    supportedProtocols: EmailProtocol[];
    imapHost: string | null;
    imapPort: number | null;
    imapSecurity: unknown;
    pop3Host: string | null;
    pop3Port: number | null;
    pop3Security: unknown;
  }): void {
    if (
      config.supportedProtocols.includes(EmailProtocol.IMAP) &&
      (!config.imapHost || !config.imapPort || !config.imapSecurity)
    ) {
      throw AppError.badRequest(
        'IMAP host, port, and security are required when IMAP is enabled',
        ErrorCode.VALIDATION_ERROR,
      );
    }

    if (
      config.supportedProtocols.includes(EmailProtocol.POP3) &&
      (!config.pop3Host || !config.pop3Port || !config.pop3Security)
    ) {
      throw AppError.badRequest(
        'POP3 host, port, and security are required when POP3 is enabled',
        ErrorCode.VALIDATION_ERROR,
      );
    }
  }
}
