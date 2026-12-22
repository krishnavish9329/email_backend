import { ErrorCode } from '../../src/common/errors/error-codes';
import { MailVerifyError } from '../../src/common/mail/imap-verify';
import { EmailProtocol, ProviderAuthType, SecurityProtocol } from '../../src/config/constants';
import { EmailService } from '../../src/modules/email/email.service';
import { MailboxService } from '../../src/modules/mailbox/mailbox.service';
import { MailboxStatus } from '../../src/modules/mailbox/mailbox.types';
import { ProviderService } from '../../src/modules/provider/provider.service';
import { ImapFetcherFn, SyncService } from '../../src/modules/sync/sync.service';

describe('SyncService', () => {
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const mailboxId = '11111111-1111-4111-8111-111111111111';

  function createMocks(status: MailboxStatus = MailboxStatus.VERIFIED) {
    const syncedAt = new Date('2026-12-21T17:30:00.000Z');

    const mailboxService = {
      assertOwnership: jest.fn(async () => ({
        id: mailboxId,
        userId,
        providerSlug: 'gmail',
        emailAddress: 'alice@gmail.com',
        status,
      })),
      getDecryptedCredentials: jest.fn(async () => ({
        mailboxId,
        userId,
        providerSlug: 'gmail',
        emailAddress: 'alice@gmail.com',
        incomingProtocol: EmailProtocol.IMAP,
        authType: ProviderAuthType.APP_PASSWORD,
        password: 'app-password',
      })),
      markSynced: jest.fn(async () => ({
        id: mailboxId,
        lastSyncAt: syncedAt,
      })),
      markStatus: jest.fn(async () => ({})),
    } as unknown as MailboxService;

    const providerService = {
      getConnectionConfig: jest.fn(async () => ({
        slug: 'gmail',
        name: 'Gmail',
        authType: ProviderAuthType.APP_PASSWORD,
        protocol: EmailProtocol.IMAP,
        incoming: { host: 'imap.gmail.com', port: 993, security: SecurityProtocol.SSL },
        smtp: { host: 'smtp.gmail.com', port: 465, security: SecurityProtocol.SSL },
      })),
    } as unknown as ProviderService;

    const emailService = {
      getMaxUid: jest.fn(async (_mbId: string, folder: string) => (folder === 'INBOX' ? 100 : 0)),
      saveMany: jest.fn(async (emails: unknown[]) => ({
        insertedCount: emails.length,
        skippedCount: 0,
      })),
    } as unknown as EmailService;

    return { mailboxService, providerService, emailService, syncedAt };
  }

  it('rejects syncing a mailbox that is not VERIFIED', async () => {
    const { mailboxService, providerService, emailService } = createMocks(MailboxStatus.PENDING);
    const fetcher = jest.fn() as unknown as ImapFetcherFn;
    const syncService = new SyncService(mailboxService, providerService, emailService, fetcher);

    await expect(syncService.syncMailbox(userId, mailboxId)).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.MAILBOX_NOT_VERIFIED,
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('fetches folders using incremental maxUid, saves emails, and updates lastSyncAt', async () => {
    const { mailboxService, providerService, emailService, syncedAt } = createMocks();

    const fetcher: ImapFetcherFn = jest.fn(async () => [
      {
        folder: 'INBOX',
        emails: [
          {
            mailboxId,
            folder: 'INBOX',
            uid: 101,
            messageId: '<101@gmail.com>',
            fromName: 'GitHub',
            fromAddress: 'noreply@github.com',
            toAddresses: [{ name: '', address: 'alice@gmail.com' }],
            ccAddresses: [],
            subject: 'PR Merged',
            snippet: 'Merged #1',
            bodyText: 'Merged #1',
            bodyHtml: '<p>Merged #1</p>',
            date: new Date(),
          },
        ],
      },
      { folder: 'SPAM', emails: [] },
    ]);

    const syncService = new SyncService(mailboxService, providerService, emailService, fetcher);
    const result = await syncService.syncMailbox(userId, mailboxId, {
      folders: ['INBOX', 'SPAM'],
      limit: 10,
    });

    expect(fetcher).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'imap.gmail.com',
        port: 993,
        user: 'alice@gmail.com',
        pass: 'app-password',
        folders: [
          { folder: 'INBOX', maxUid: 100, limit: 10 },
          { folder: 'SPAM', maxUid: 0, limit: 10 },
        ],
      }),
    );
    expect(result).toEqual({
      mailboxId,
      syncedAt,
      totalInserted: 1,
      totalSkipped: 0,
      folders: [
        { folder: 'INBOX', fetchedCount: 1, insertedCount: 1, skippedCount: 0 },
        { folder: 'SPAM', fetchedCount: 0, insertedCount: 0, skippedCount: 0 },
      ],
    });
    expect(mailboxService.markSynced).toHaveBeenCalledWith(mailboxId);
  });

  it('marks mailbox FAILED and throws safe SYNC_FAILED when IMAP auth fails', async () => {
    const { mailboxService, providerService, emailService } = createMocks();
    const fetcher: ImapFetcherFn = jest.fn(async () => {
      throw new MailVerifyError('AUTH_FAILED', 'RAW CREDENTIAL ERROR');
    });

    const syncService = new SyncService(mailboxService, providerService, emailService, fetcher);

    await expect(syncService.syncMailbox(userId, mailboxId)).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.SYNC_FAILED,
      message: 'IMAP authentication failed. Please re-verify your mailbox app password',
    });
    expect(mailboxService.markStatus).toHaveBeenCalledWith(
      mailboxId,
      MailboxStatus.FAILED,
      'IMAP authentication failed. Please re-verify your mailbox app password',
    );
  });
});
