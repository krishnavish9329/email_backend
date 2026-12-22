import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  fetchImapFolders,
  ImapFetchParams,
  ImapFolderFetchResult,
} from '../../common/mail/imap-fetch';
import { MailVerifyError } from '../../common/mail/imap-verify';
import { EmailService } from '../email/email.service';
import { MailboxService } from '../mailbox/mailbox.service';
import { MailboxStatus } from '../mailbox/mailbox.types';
import { ProviderService } from '../provider/provider.service';
import {
  DEFAULT_SYNC_FOLDERS,
  FolderSyncSummary,
  SyncMailboxInput,
  SyncMailboxResult,
} from './sync.types';

export type ImapFetcherFn = (params: ImapFetchParams) => Promise<ImapFolderFetchResult[]>;

const DEFAULT_INITIAL_SYNC_LIMIT = 25;

function toSafeSyncErrorMessage(err: unknown): string {
  if (err instanceof MailVerifyError) {
    switch (err.code) {
      case 'AUTH_FAILED':
        return 'IMAP authentication failed. Please re-verify your mailbox app password';
      case 'TIMEOUT':
        return 'Mail server connection timed out during sync. Please try again';
      case 'NETWORK':
        return 'Unable to connect securely to the mail server during sync';
    }
  }
  return 'Failed to sync emails from the mail server';
}

export class SyncService {
  constructor(
    private readonly mailboxService: MailboxService,
    private readonly providerService: ProviderService,
    private readonly emailService: EmailService,
    private readonly imapFetcher: ImapFetcherFn = fetchImapFolders,
  ) {}

  /**
   * Syncs emails via IMAP for a verified mailbox owned by the user.
   * Uses incremental UID tracking per folder and saves idempotently via EmailService.
   */
  async syncMailbox(
    userId: string,
    mailboxId: string,
    input: SyncMailboxInput = {},
  ): Promise<SyncMailboxResult> {
    const mailbox = await this.mailboxService.assertOwnership(userId, mailboxId);
    if (mailbox.status !== MailboxStatus.VERIFIED) {
      throw AppError.badRequest(
        'Mailbox must be verified before syncing emails',
        ErrorCode.MAILBOX_NOT_VERIFIED,
      );
    }

    const creds = await this.mailboxService.getDecryptedCredentials(mailboxId);
    const connectionConfig = await this.providerService.getConnectionConfig(
      creds.providerSlug,
      creds.incomingProtocol,
    );

    const targetFolders = Array.from(new Set(input.folders ?? [...DEFAULT_SYNC_FOLDERS]));
    const limit = input.limit ?? DEFAULT_INITIAL_SYNC_LIMIT;

    const folderRequests = await Promise.all(
      targetFolders.map(async (folder) => ({
        folder,
        maxUid: await this.emailService.getMaxUid(mailboxId, folder),
        limit,
      })),
    );

    let fetchedFolders: ImapFolderFetchResult[];
    try {
      fetchedFolders = await this.imapFetcher({
        host: connectionConfig.incoming.host,
        port: connectionConfig.incoming.port,
        security: connectionConfig.incoming.security,
        user: creds.emailAddress,
        pass: creds.password,
        mailboxId,
        folders: folderRequests,
      });
    } catch (err) {
      const safeMessage = toSafeSyncErrorMessage(err);
      if (err instanceof MailVerifyError && err.code === 'AUTH_FAILED') {
        await this.mailboxService.markStatus(mailboxId, MailboxStatus.FAILED, safeMessage);
      }
      throw AppError.badRequest(safeMessage, ErrorCode.SYNC_FAILED);
    }

    const summaries: FolderSyncSummary[] = [];
    let totalInserted = 0;
    let totalSkipped = 0;

    for (const folderResult of fetchedFolders) {
      const saved = await this.emailService.saveMany(folderResult.emails);
      totalInserted += saved.insertedCount;
      totalSkipped += saved.skippedCount;
      summaries.push({
        folder: folderResult.folder,
        fetchedCount: folderResult.emails.length,
        insertedCount: saved.insertedCount,
        skippedCount: saved.skippedCount,
      });
    }

    const updatedMailbox = await this.mailboxService.markSynced(mailboxId);

    return {
      mailboxId,
      syncedAt: updatedMailbox.lastSyncAt ?? new Date(),
      totalInserted,
      totalSkipped,
      folders: summaries,
    };
  }
}
