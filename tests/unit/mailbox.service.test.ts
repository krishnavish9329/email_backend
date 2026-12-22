import { ErrorCode } from '../../src/common/errors/error-codes';
import { MailVerifyError } from '../../src/common/mail/imap-verify';
import { EmailProtocol, ProviderAuthType, SecurityProtocol } from '../../src/config/constants';
import { IMailboxRepository } from '../../src/modules/mailbox/mailbox.repository';
import { MailboxService } from '../../src/modules/mailbox/mailbox.service';
import { MailboxRecord, MailboxStatus } from '../../src/modules/mailbox/mailbox.types';
import { IProviderRepository } from '../../src/modules/provider/provider.repository';
import { ProviderService } from '../../src/modules/provider/provider.service';
import { ProviderRecord } from '../../src/modules/provider/provider.types';

const gmailProvider: ProviderRecord = {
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
  pop3Host: null,
  pop3Port: null,
  pop3Security: null,
  domains: ['gmail.com', 'googlemail.com'],
  createdAt: new Date(),
  updatedAt: new Date(),
};

function createInMemoryMailboxRepo(): IMailboxRepository {
  const store = new Map<string, MailboxRecord>();

  return {
    async create(data) {
      const now = new Date();
      const record: MailboxRecord = {
        ...data,
        lastSyncAt: null,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      };
      store.set(record.id, record);
      return record;
    },
    async findById(id) {
      return store.get(id) ?? null;
    },
    async findByIdAndUserId(id, userId) {
      const found = store.get(id);
      return found && found.userId === userId ? found : null;
    },
    async findByUserId(userId) {
      return Array.from(store.values()).filter((m) => m.userId === userId);
    },
    async countByUserId(userId) {
      return Array.from(store.values()).filter((m) => m.userId === userId).length;
    },
    async findByUserAndEmail(userId, emailAddress) {
      return (
        Array.from(store.values()).find(
          (m) => m.userId === userId && m.emailAddress === emailAddress,
        ) ?? null
      );
    },
    async update(id, userId, data) {
      const found = store.get(id);
      if (!found || found.userId !== userId) return null;
      const updated: MailboxRecord = {
        ...found,
        ...data,
        updatedAt: new Date(),
      };
      store.set(id, updated);
      return updated;
    },
    async updateStatus(id, status, lastError) {
      const found = store.get(id);
      if (!found) return null;
      const updated: MailboxRecord = {
        ...found,
        status,
        lastError,
        updatedAt: new Date(),
      };
      store.set(id, updated);
      return updated;
    },
    async updateLastSyncAt(id) {
      const found = store.get(id);
      if (!found) return null;
      const now = new Date();
      const updated: MailboxRecord = {
        ...found,
        lastSyncAt: now,
        lastError: null,
        updatedAt: now,
      };
      store.set(id, updated);
      return updated;
    },
    async deleteByIdAndUserId(id, userId) {
      const found = store.get(id);
      if (!found || found.userId !== userId) return false;
      store.delete(id);
      return true;
    },
    async findVerified() {
      return Array.from(store.values()).filter((m) => m.status === MailboxStatus.VERIFIED);
    },
  };
}

function createProviderService(): ProviderService {
  const repo: IProviderRepository = {
    findActive: jest.fn(async () => [gmailProvider]),
    findBySlug: jest.fn(async (slug: string) => (slug === 'gmail' ? gmailProvider : null)),
    findById: jest.fn(async (id: string) => (id === gmailProvider.id ? gmailProvider : null)),
    findActiveByDomain: jest.fn(async (domain: string) =>
      gmailProvider.domains.includes(domain) ? gmailProvider : null,
    ),
    create: jest.fn(),
    update: jest.fn(),
    softDelete: jest.fn(),
  };
  return new ProviderService(repo, async (host) => host);
}

describe('MailboxService', () => {
  const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const secretPass = 'abcd-efgh-ijkl-mnop';

  it('encrypts the app password in DB and never returns secrets in DTOs', async () => {
    const repo = createInMemoryMailboxRepo();
    const providerService = createProviderService();
    const imapMock = jest.fn(async () => ({ verified: true as const }));
    const smtpMock = jest.fn(async () => ({ verified: true as const }));
    const service = new MailboxService(repo, providerService, imapMock, smtpMock);

    const dto = await service.createMailbox(userA, {
      providerSlug: 'gmail',
      emailAddress: 'alice@gmail.com',
      appPassword: secretPass,
      displayName: 'Alice Gmail',
    });

    expect(dto.status).toBe(MailboxStatus.PENDING);
    expect(JSON.stringify(dto)).not.toContain(secretPass);
    expect(dto).not.toHaveProperty('credentialCipher');
    expect(dto).not.toHaveProperty('credentialIv');
    expect(dto).not.toHaveProperty('credentialTag');

    const stored = await repo.findById(dto.id);
    expect(stored).not.toBeNull();
    expect(stored!.credentialCipher).not.toBe(secretPass);
    expect(stored!.credentialCipher.length).toBeGreaterThan(10);

    const decrypted = await service.getDecryptedCredentials(dto.id);
    expect(decrypted.password).toBe(secretPass);
  });

  it('rejects POP3 and OAUTH2 with clear errors', async () => {
    const service = new MailboxService(
      createInMemoryMailboxRepo(),
      createProviderService(),
      jest.fn(),
      jest.fn(),
    );

    await expect(
      service.createMailbox(userA, {
        providerSlug: 'gmail',
        emailAddress: 'alice@gmail.com',
        appPassword: secretPass,
        incomingProtocol: EmailProtocol.POP3,
      }),
    ).rejects.toMatchObject({ code: ErrorCode.UNSUPPORTED_PROTOCOL });

    await expect(
      service.createMailbox(userA, {
        providerSlug: 'gmail',
        emailAddress: 'alice@gmail.com',
        appPassword: secretPass,
        authType: ProviderAuthType.OAUTH2,
      }),
    ).rejects.toMatchObject({ code: ErrorCode.UNSUPPORTED_AUTH_TYPE });
  });

  it('enforces ownership isolation: user B receives 404 on user A mailbox', async () => {
    const service = new MailboxService(
      createInMemoryMailboxRepo(),
      createProviderService(),
      jest.fn(async () => ({ verified: true as const })),
      jest.fn(async () => ({ verified: true as const })),
    );

    const created = await service.createMailbox(userA, {
      providerSlug: 'gmail',
      emailAddress: 'alice@gmail.com',
      appPassword: secretPass,
    });

    expect(await service.listMailboxes(userB)).toEqual([]);

    await expect(service.verifyMailbox(userB, created.id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCode.MAILBOX_NOT_FOUND,
    });
    await expect(
      service.updateMailbox(userB, created.id, { label: 'Hacked' }),
    ).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCode.MAILBOX_NOT_FOUND,
    });
    await expect(service.deleteMailbox(userB, created.id)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCode.MAILBOX_NOT_FOUND,
    });
  });

  it('marks mailbox VERIFIED on IMAP + SMTP success and FAILED with safe message on auth failure', async () => {
    const repo = createInMemoryMailboxRepo();
    const imapMock = jest.fn(async () => ({ verified: true as const }));
    const smtpMock = jest.fn(async () => ({ verified: true as const }));
    const service = new MailboxService(repo, createProviderService(), imapMock, smtpMock);

    const created = await service.createMailbox(userA, {
      providerSlug: 'gmail',
      emailAddress: 'alice@gmail.com',
      appPassword: secretPass,
    });

    const verified = await service.verifyMailbox(userA, created.id);
    expect(verified.status).toBe(MailboxStatus.VERIFIED);
    expect(verified.lastError).toBeNull();
    expect(imapMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'imap.gmail.com',
        port: 993,
        user: 'alice@gmail.com',
        pass: secretPass,
      }),
    );
    expect(smtpMock).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        user: 'alice@gmail.com',
        pass: secretPass,
      }),
    );

    // Now simulate IMAP auth failure with raw server message that must NOT leak
    imapMock.mockRejectedValueOnce(
      new MailVerifyError('AUTH_FAILED', 'RAW SERVER OUTPUT: [AUTHENTICATIONFAILED]'),
    );

    await expect(service.verifyMailbox(userA, created.id)).rejects.toMatchObject({
      code: ErrorCode.MAILBOX_VERIFICATION_FAILED,
      message: 'App password is incorrect or 2-Step Verification is not enabled',
    });

    const afterFail = await repo.findById(created.id);
    expect(afterFail!.status).toBe(MailboxStatus.FAILED);
    expect(afterFail!.lastError).toBe(
      'App password is incorrect or 2-Step Verification is not enabled',
    );
  });

  it('resets status to PENDING when appPassword is updated', async () => {
    const service = new MailboxService(
      createInMemoryMailboxRepo(),
      createProviderService(),
      jest.fn(async () => ({ verified: true as const })),
      jest.fn(async () => ({ verified: true as const })),
    );

    const created = await service.createMailbox(userA, {
      providerSlug: 'gmail',
      emailAddress: 'alice@gmail.com',
      appPassword: secretPass,
    });
    const verified = await service.verifyMailbox(userA, created.id);
    expect(verified.status).toBe(MailboxStatus.VERIFIED);

    const updated = await service.updateMailbox(userA, created.id, {
      appPassword: 'new-app-password',
    });
    expect(updated.status).toBe(MailboxStatus.PENDING);
    expect(JSON.stringify(updated)).not.toContain('new-app-password');
  });
});
