import { AppError } from '../../src/common/errors/app-error';
import { ErrorCode } from '../../src/common/errors/error-codes';
import {
  EmailProtocol,
  ProviderAuthType,
  SecurityProtocol,
} from '../../src/config/constants';
import { IProviderRepository } from '../../src/modules/provider/provider.repository';
import { HostValidatorFn, ProviderService } from '../../src/modules/provider/provider.service';
import { ProviderRecord } from '../../src/modules/provider/provider.types';

describe('ProviderService', () => {
  let providerRepo: jest.Mocked<IProviderRepository>;
  let hostValidator: jest.MockedFunction<HostValidatorFn>;
  let service: ProviderService;

  const gmailRecord: ProviderRecord = {
    id: '11111111-1111-4111-8111-111111111111',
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
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    providerRepo = {
      findActive: jest.fn(),
      findBySlug: jest.fn(),
      findById: jest.fn(),
      findActiveByDomain: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      softDelete: jest.fn(),
    };
    hostValidator = jest.fn(async (host: string) => host.trim().toLowerCase());
    service = new ProviderService(providerRepo, hostValidator);
  });

  describe('listActiveProviders', () => {
    it('returns only safe fields and never exposes host or port', async () => {
      providerRepo.findActive.mockResolvedValue([gmailRecord]);

      const result = await service.listActiveProviders();

      expect(result).toEqual([
        {
          id: gmailRecord.id,
          slug: 'gmail',
          name: 'Gmail',
          logoUrl: null,
          helpUrl: gmailRecord.helpUrl,
          authType: ProviderAuthType.APP_PASSWORD,
          supportedProtocols: [EmailProtocol.IMAP],
          requiredInputs: ['emailAddress', 'appPassword'],
        },
      ]);
      const serialized = JSON.stringify(result[0]);
      expect(serialized).not.toContain('imapHost');
      expect(serialized).not.toContain('smtpHost');
      expect(serialized).not.toContain('pop3Host');
      expect(serialized).not.toContain('993');
      expect(serialized).not.toContain('465');
    });
  });

  describe('resolveByEmail', () => {
    it('resolves provider by email domain', async () => {
      providerRepo.findActiveByDomain.mockResolvedValue(gmailRecord);

      const result = await service.resolveByEmail('User@GoogleMail.com');

      expect(providerRepo.findActiveByDomain).toHaveBeenCalledWith('googlemail.com');
      expect(result.slug).toBe('gmail');
      expect(result).not.toHaveProperty('imapHost');
    });

    it('throws PROVIDER_NOT_FOUND when no active provider matches domain', async () => {
      providerRepo.findActiveByDomain.mockResolvedValue(null);

      await expect(service.resolveByEmail('user@unknown.example')).rejects.toMatchObject({
        code: ErrorCode.PROVIDER_NOT_FOUND,
        statusCode: 404,
      });
    });
  });

  describe('getConnectionConfig', () => {
    it('returns incoming IMAP and SMTP settings for Gmail + IMAP', async () => {
      providerRepo.findBySlug.mockResolvedValue(gmailRecord);

      const config = await service.getConnectionConfig('gmail', EmailProtocol.IMAP);

      expect(config).toEqual({
        slug: 'gmail',
        name: 'Gmail',
        authType: ProviderAuthType.APP_PASSWORD,
        protocol: EmailProtocol.IMAP,
        incoming: {
          host: 'imap.gmail.com',
          port: 993,
          security: SecurityProtocol.SSL,
        },
        smtp: {
          host: 'smtp.gmail.com',
          port: 465,
          security: SecurityProtocol.SSL,
        },
      });
    });

    it('rejects Gmail + POP3 because POP3 is not enabled', async () => {
      providerRepo.findBySlug.mockResolvedValue(gmailRecord);

      await expect(service.getConnectionConfig('gmail', EmailProtocol.POP3)).rejects.toMatchObject({
        code: ErrorCode.PROTOCOL_NOT_SUPPORTED,
        statusCode: 400,
      });
    });

    it('rejects inactive provider', async () => {
      providerRepo.findBySlug.mockResolvedValue({ ...gmailRecord, isActive: false });

      await expect(service.getConnectionConfig('gmail', EmailProtocol.IMAP)).rejects.toMatchObject({
        code: ErrorCode.PROVIDER_INACTIVE,
        statusCode: 400,
      });
    });
  });

  describe('createProvider / updateProvider / deleteProvider', () => {
    it('validates all hosts and rejects SSRF hosts', async () => {
      providerRepo.findBySlug.mockResolvedValue(null);
      hostValidator.mockRejectedValueOnce(
        AppError.badRequest('Host is not allowed', ErrorCode.INVALID_HOST),
      );

      await expect(
        service.createProvider({
          slug: 'internal',
          name: 'Internal',
          authType: ProviderAuthType.APP_PASSWORD,
          supportedProtocols: [EmailProtocol.IMAP],
          imapHost: 'imap.example.com',
          imapPort: 993,
          imapSecurity: SecurityProtocol.SSL,
          smtpHost: '127.0.0.1',
          smtpPort: 465,
          smtpSecurity: SecurityProtocol.SSL,
          domains: ['example.com'],
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.INVALID_HOST,
        statusCode: 400,
      });
      expect(providerRepo.create).not.toHaveBeenCalled();
    });

    it('rejects duplicate slug on create', async () => {
      providerRepo.findBySlug.mockResolvedValue(gmailRecord);

      await expect(
        service.createProvider({
          slug: 'gmail',
          name: 'Gmail',
          authType: ProviderAuthType.APP_PASSWORD,
          supportedProtocols: [EmailProtocol.IMAP],
          imapHost: 'imap.gmail.com',
          imapPort: 993,
          imapSecurity: SecurityProtocol.SSL,
          smtpHost: 'smtp.gmail.com',
          smtpPort: 465,
          smtpSecurity: SecurityProtocol.SSL,
          domains: ['gmail.com'],
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.PROVIDER_ALREADY_EXISTS,
        statusCode: 409,
      });
    });

    it('rejects enabling IMAP without IMAP host/port/security', async () => {
      providerRepo.findBySlug.mockResolvedValue(null);

      await expect(
        service.createProvider({
          slug: 'broken',
          name: 'Broken',
          authType: ProviderAuthType.APP_PASSWORD,
          supportedProtocols: [EmailProtocol.IMAP],
          smtpHost: 'smtp.example.com',
          smtpPort: 465,
          smtpSecurity: SecurityProtocol.SSL,
          domains: ['example.com'],
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
      });
    });

    it('soft deletes a provider by setting isActive to false', async () => {
      providerRepo.softDelete.mockResolvedValue({ ...gmailRecord, isActive: false });

      const result = await service.deleteProvider(gmailRecord.id);

      expect(result).toEqual({ id: gmailRecord.id, isActive: false });
    });
  });
});
