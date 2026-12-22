import { ImapFlow, ListResponse } from 'imapflow';
import { AddressObject, simpleParser } from 'mailparser';
import { SecurityProtocol } from '../../config/constants';
import { env } from '../../config/env';
import {
  EmailAddress,
  SaveAttachmentInput,
  SaveParsedEmailInput,
} from '../../modules/email/email.types';
import { MailVerifyError } from './imap-verify';

export interface ImapFolderSyncRequest {
  folder: string;
  maxUid: number;
  limit: number;
}

export interface ImapFetchParams {
  host: string;
  port: number;
  security: SecurityProtocol;
  user: string;
  pass: string;
  mailboxId: string;
  folders: ImapFolderSyncRequest[];
  timeoutMs?: number;
}

export interface ImapFolderFetchResult {
  folder: string;
  emails: SaveParsedEmailInput[];
}

const SPECIAL_USE_MAP: Record<string, string> = {
  '\\Inbox': 'INBOX',
  '\\Sent': 'SENT',
  '\\Junk': 'SPAM',
  '\\Trash': 'TRASH',
  '\\Drafts': 'DRAFTS',
};

function resolveFolderPathMap(list: ListResponse[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const item of list) {
    if (item.path.toUpperCase() === 'INBOX') {
      map.set('INBOX', item.path);
      continue;
    }
    if (item.specialUse && SPECIAL_USE_MAP[item.specialUse]) {
      map.set(SPECIAL_USE_MAP[item.specialUse], item.path);
      continue;
    }
    const lower = item.path.toLowerCase();
    if (lower.includes('sent') && !map.has('SENT')) map.set('SENT', item.path);
    else if ((lower.includes('spam') || lower.includes('junk')) && !map.has('SPAM')) {
      map.set('SPAM', item.path);
    } else if ((lower.includes('trash') || lower.includes('bin')) && !map.has('TRASH')) {
      map.set('TRASH', item.path);
    } else if (lower.includes('draft') && !map.has('DRAFTS')) {
      map.set('DRAFTS', item.path);
    }
  }
  return map;
}

function mapAddresses(addrObj?: AddressObject | AddressObject[]): EmailAddress[] {
  if (!addrObj) return [];
  const list = Array.isArray(addrObj) ? addrObj : [addrObj];
  const result: EmailAddress[] = [];
  for (const group of list) {
    for (const item of group.value) {
      if (item.address) {
        result.push({ name: item.name ?? '', address: item.address });
      }
    }
  }
  return result;
}

function buildSnippet(text: string, html: string): string {
  const raw = text || html.replace(/<[^>]+>/g, ' ');
  return raw.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function classifyFetchError(err: unknown): MailVerifyError {
  if (err instanceof MailVerifyError) return err;
  const errObj = err as {
    code?: string;
    authenticationFailed?: boolean;
    responseStatus?: string;
    message?: string;
  };
  const code = (errObj.code ?? '').toUpperCase();
  const message = (errObj.message ?? '').toLowerCase();

  if (
    errObj.authenticationFailed === true ||
    errObj.responseStatus === 'NO' ||
    code === 'EAUTH' ||
    message.includes('authenticationfailed') ||
    message.includes('invalid credentials')
  ) {
    return new MailVerifyError(
      'AUTH_FAILED',
      'IMAP authentication failed. Please verify your app password.',
    );
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT' || message.includes('timeout')) {
    return new MailVerifyError('TIMEOUT', 'IMAP sync timed out while contacting the mail server.');
  }
  return new MailVerifyError('NETWORK', 'Unable to sync emails from the mail server.');
}

/**
 * Connects to an IMAP server, fetches new/recent messages for the requested folders,
 * parses MIME bodies & attachment metadata, and returns SaveParsedEmailInput arrays.
 */
export async function fetchImapFolders(params: ImapFetchParams): Promise<ImapFolderFetchResult[]> {
  const timeoutMs = params.timeoutMs ?? env.IMAP_TIMEOUT_MS;
  const isImplicitTls =
    params.security === SecurityProtocol.SSL || params.security === SecurityProtocol.TLS;

  const client = new ImapFlow({
    host: params.host,
    port: params.port,
    secure: isImplicitTls,
    auth: { user: params.user, pass: params.pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    logger: false,
  });

  const results: ImapFolderFetchResult[] = [];

  try {
    await client.connect();
    const serverFolders = await client.list();
    const pathMap = resolveFolderPathMap(serverFolders);

    for (const req of params.folders) {
      const serverPath = pathMap.get(req.folder);
      if (!serverPath) {
        results.push({ folder: req.folder, emails: [] });
        continue;
      }

      const folderEmails: SaveParsedEmailInput[] = [];
      const lock = await client.getMailboxLock(serverPath);

      try {
        const total = client.mailbox && typeof client.mailbox !== 'boolean'
          ? client.mailbox.exists
          : 0;
        if (total === 0) {
          results.push({ folder: req.folder, emails: [] });
          continue;
        }

        const useUidRange = req.maxUid > 0;
        const range = useUidRange
          ? `${req.maxUid + 1}:*`
          : `${Math.max(1, total - req.limit + 1)}:*`;

        for await (const msg of client.fetch(
          range,
          { uid: true, flags: true, source: true },
          useUidRange ? { uid: true } : undefined,
        )) {
          if (useUidRange && msg.uid <= req.maxUid) {
            continue;
          }
          if (!msg.source) {
            continue;
          }

          const parsed = await simpleParser(msg.source);
          const fromList = mapAddresses(parsed.from);
          const fromFirst = fromList[0] ?? { name: '', address: '' };
          const bodyText = parsed.text ?? '';
          const bodyHtml = typeof parsed.html === 'string' ? parsed.html : '';

          const attachments: SaveAttachmentInput[] = (parsed.attachments ?? []).map((att, idx) => ({
            filename: att.filename ?? `attachment-${idx + 1}`,
            mimeType: att.contentType ?? 'application/octet-stream',
            size: att.size ?? 0,
            partId: String(idx + 1),
            contentId: att.contentId ?? null,
          }));

          folderEmails.push({
            mailboxId: params.mailboxId,
            folder: req.folder,
            uid: msg.uid,
            messageId: parsed.messageId ?? `<uid-${msg.uid}@${req.folder.toLowerCase()}.local>`,
            fromName: fromFirst.name,
            fromAddress: fromFirst.address,
            toAddresses: mapAddresses(parsed.to),
            ccAddresses: mapAddresses(parsed.cc),
            subject: parsed.subject ?? '',
            snippet: buildSnippet(bodyText, bodyHtml),
            bodyText,
            bodyHtml,
            date: parsed.date ?? new Date(),
            isRead: msg.flags?.has('\\Seen') ?? false,
            isStarred: msg.flags?.has('\\Flagged') ?? false,
            attachments,
          });
        }
      } finally {
        lock.release();
      }

      results.push({ folder: req.folder, emails: folderEmails });
    }

    return results;
  } catch (err) {
    throw classifyFetchError(err);
  } finally {
    try {
      await client.logout();
    } catch {
      // Ignore logout errors
    }
  }
}
