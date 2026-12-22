import crypto from 'crypto';
import { AppError } from '../../src/common/errors/app-error';
import { ErrorCode } from '../../src/common/errors/error-codes';
import { IEmailRepository } from '../../src/modules/email/email.repository';
import { EmailService } from '../../src/modules/email/email.service';
import {
  AttachmentRecord,
  EmailListItemDto,
  EmailRecord,
  SaveParsedEmailInput,
} from '../../src/modules/email/email.types';
import { MailboxService } from '../../src/modules/mailbox/mailbox.service';

function toListItem(record: EmailRecord): EmailListItemDto {
  return {
    id: record.id,
    mailboxId: record.mailboxId,
    folder: record.folder,
    uid: record.uid,
    messageId: record.messageId,
    fromName: record.fromName,
    fromAddress: record.fromAddress,
    toAddresses: record.toAddresses,
    ccAddresses: record.ccAddresses,
    subject: record.subject,
    snippet: record.snippet,
    date: record.date,
    isRead: record.isRead,
    isStarred: record.isStarred,
    hasAttachments: record.hasAttachments,
    createdAt: record.createdAt,
  };
}

function createInMemoryEmailRepo(): IEmailRepository {
  const emails = new Map<string, EmailRecord>();
  const attachments = new Map<string, AttachmentRecord[]>();

  const saveOne = (input: SaveParsedEmailInput): { inserted: boolean; emailId: string | null } => {
    const duplicate = Array.from(emails.values()).find(
      (e) => e.mailboxId === input.mailboxId && e.folder === input.folder && e.uid === input.uid,
    );
    if (duplicate) {
      return { inserted: false, emailId: null };
    }

    const id = crypto.randomUUID();
    const atts = input.attachments ?? [];
    const record: EmailRecord = {
      id,
      mailboxId: input.mailboxId,
      folder: input.folder,
      uid: input.uid,
      messageId: input.messageId,
      fromName: input.fromName,
      fromAddress: input.fromAddress,
      toAddresses: input.toAddresses,
      ccAddresses: input.ccAddresses,
      subject: input.subject,
      snippet: input.snippet,
      bodyText: input.bodyText,
      bodyHtml: input.bodyHtml,
      date: input.date,
      isRead: input.isRead ?? false,
      isStarred: input.isStarred ?? false,
      hasAttachments: atts.length > 0,
      isDeleted: false,
      createdAt: new Date(),
    };
    emails.set(id, record);
    attachments.set(
      id,
      atts.map((a) => ({
        id: crypto.randomUUID(),
        emailId: id,
        filename: a.filename,
        mimeType: a.mimeType,
        size: a.size,
        partId: a.partId,
        contentId: a.contentId ?? null,
      })),
    );

    return { inserted: true, emailId: id };
  };

  return {
    async saveIdempotent(input) {
      return saveOne(input);
    },
    async saveManyIdempotent(inputs) {
      let insertedCount = 0;
      let skippedCount = 0;
      for (const input of inputs) {
        const res = saveOne(input);
        if (res.inserted) insertedCount += 1;
        else skippedCount += 1;
      }
      return { insertedCount, skippedCount };
    },
    async listByMailbox(mailboxId, options) {
      let rows = Array.from(emails.values()).filter(
        (e) => e.mailboxId === mailboxId && e.folder === options.folder && !e.isDeleted,
      );

      if (options.unread === true) {
        rows = rows.filter((e) => !e.isRead);
      } else if (options.unread === false) {
        rows = rows.filter((e) => e.isRead);
      }

      if (options.q) {
        const needle = options.q.toLowerCase();
        rows = rows.filter(
          (e) =>
            e.subject.toLowerCase().includes(needle) ||
            e.fromName.toLowerCase().includes(needle) ||
            e.fromAddress.toLowerCase().includes(needle) ||
            e.snippet.toLowerCase().includes(needle),
        );
      }

      rows.sort((a, b) => {
        const timeDiff = b.date.getTime() - a.date.getTime();
        if (timeDiff !== 0) return timeDiff;
        return b.id.localeCompare(a.id);
      });

      if (options.cursor) {
        const cursorTime = options.cursor.date.getTime();
        const cursorId = options.cursor.id;
        rows = rows.filter((e) => {
          const t = e.date.getTime();
          return t < cursorTime || (t === cursorTime && e.id < cursorId);
        });
      }

      const hasMore = rows.length > options.limit;
      const sliced = hasMore ? rows.slice(0, options.limit) : rows;
      return {
        items: sliced.map(toListItem),
        hasMore,
      };
    },
    async findById(id) {
      const found = emails.get(id);
      return found && !found.isDeleted ? found : null;
    },
    async findAttachmentsByEmailId(emailId) {
      return attachments.get(emailId) ?? [];
    },
    async updateFlags(id, input) {
      const found = emails.get(id);
      if (!found || found.isDeleted) return null;
      const updated: EmailRecord = {
        ...found,
        ...(input.isRead !== undefined ? { isRead: input.isRead } : {}),
        ...(input.isStarred !== undefined ? { isStarred: input.isStarred } : {}),
      };
      emails.set(id, updated);
      return toListItem(updated);
    },
    async softDelete(id) {
      const found = emails.get(id);
      if (!found || found.isDeleted) return false;
      emails.set(id, { ...found, isDeleted: true });
      return true;
    },
    async getFolderCounts(mailboxId) {
      const map = new Map<string, { folder: string; total: number; unread: number; read: number }>();
      for (const e of emails.values()) {
        if (e.mailboxId !== mailboxId || e.isDeleted) continue;
        const entry = map.get(e.folder) ?? { folder: e.folder, total: 0, unread: 0, read: 0 };
        entry.total += 1;
        if (e.isRead) entry.read += 1;
        else entry.unread += 1;
        map.set(e.folder, entry);
      }
      return Array.from(map.values()).sort((a, b) => a.folder.localeCompare(b.folder));
    },
    async getMaxUid(mailboxId, folder) {
      let max = 0;
      for (const e of emails.values()) {
        if (e.mailboxId === mailboxId && e.folder === folder && e.uid > max) {
          max = e.uid;
        }
      }
      return max;
    },
  };
}

describe('EmailService', () => {
  const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const mailboxA = '11111111-1111-4111-8111-111111111111';

  function createMailboxServiceMock(): MailboxService {
    return {
      assertOwnership: jest.fn(async (userId: string, mailboxId: string) => {
        if (userId !== userA || mailboxId !== mailboxA) {
          throw AppError.notFound('Mailbox not found', ErrorCode.MAILBOX_NOT_FOUND);
        }
        return {} as never;
      }),
    } as unknown as MailboxService;
  }

  function makeSampleInput(uid: number, overrides: Partial<SaveParsedEmailInput> = {}): SaveParsedEmailInput {
    return {
      mailboxId: mailboxA,
      folder: 'INBOX',
      uid,
      messageId: `<msg-${uid}@example.com>`,
      fromName: `Sender ${uid}`,
      fromAddress: `sender${uid}@example.com`,
      toAddresses: [{ name: 'Alice', address: 'alice@gmail.com' }],
      ccAddresses: [],
      subject: `Subject ${uid}`,
      snippet: `Snippet ${uid}`,
      bodyText: `Plain text ${uid}`,
      bodyHtml: `<p>Hello ${uid}</p>`,
      date: new Date(Date.UTC(2026, 0, 1, 12, uid, 0)),
      isRead: false,
      isStarred: false,
      ...overrides,
    };
  }

  it('saves parsed emails idempotently without duplicates', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    const input = makeSampleInput(101);
    const first = await service.saveParsedEmail(input);
    const second = await service.saveParsedEmail(input);

    expect(first.inserted).toBe(true);
    expect(second.inserted).toBe(false);

    const batch = await service.saveMany([input, makeSampleInput(102)]);
    expect(batch).toEqual({ insertedCount: 1, skippedCount: 1 });
  });

  it('supports cursor pagination without omitting or duplicating items', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    await service.saveMany([
      makeSampleInput(1),
      makeSampleInput(2),
      makeSampleInput(3),
      makeSampleInput(4),
      makeSampleInput(5),
    ]);

    const page1 = await service.listEmails(userA, mailboxA, { limit: 2, folder: 'INBOX' });
    expect(page1.items.map((e) => e.uid)).toEqual([5, 4]);
    expect(page1.nextCursor).not.toBeNull();
    expect(page1.items[0]).not.toHaveProperty('bodyHtml');
    expect(page1.items[0]).not.toHaveProperty('bodyText');

    const page2 = await service.listEmails(userA, mailboxA, {
      limit: 2,
      folder: 'INBOX',
      cursor: page1.nextCursor!,
    });
    expect(page2.items.map((e) => e.uid)).toEqual([3, 2]);
    expect(page2.nextCursor).not.toBeNull();

    const page3 = await service.listEmails(userA, mailboxA, {
      limit: 2,
      folder: 'INBOX',
      cursor: page2.nextCursor!,
    });
    expect(page3.items.map((e) => e.uid)).toEqual([1]);
    expect(page3.nextCursor).toBeNull();
  });

  it('filters by unread status and searches by subject, sender, or snippet', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    await service.saveMany([
      makeSampleInput(1, { isRead: true, subject: 'Invoice January' }),
      makeSampleInput(2, { isRead: false, subject: 'Project Alpha Update' }),
      makeSampleInput(3, { isRead: false, fromName: 'Billing Bot', subject: 'Receipt' }),
    ]);

    const unreadOnly = await service.listEmails(userA, mailboxA, {
      limit: 10,
      folder: 'INBOX',
      unread: true,
    });
    expect(unreadOnly.items.map((e) => e.uid)).toEqual([3, 2]);

    const searched = await service.listEmails(userA, mailboxA, {
      limit: 10,
      folder: 'INBOX',
      q: 'alpha',
    });
    expect(searched.items.map((e) => e.uid)).toEqual([2]);
  });

  it('sanitizes dangerous HTML tags/attributes and optionally blocks remote images', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    const saved = await service.saveParsedEmail(
      makeSampleInput(10, {
        bodyHtml: `
          <div>
            <p onclick="alert('xss')">Safe text</p>
            <script>alert('xss')</script>
            <iframe src="https://evil.test"></iframe>
            <a href="javascript:alert(1)">Bad</a>
            <img src="https://tracker.test/pixel.png" alt="tracker" />
          </div>
        `,
        attachments: [
          { filename: 'doc.pdf', mimeType: 'application/pdf', size: 2048, partId: '2' },
        ],
      }),
    );

    const detail = await service.getEmailById(userA, saved.emailId!);
    expect(detail.bodyHtml).toContain('Safe text');
    expect(detail.bodyHtml).not.toContain('<script');
    expect(detail.bodyHtml).not.toContain('onclick');
    expect(detail.bodyHtml).not.toContain('<iframe');
    expect(detail.bodyHtml).not.toContain('javascript:');
    expect(detail.bodyHtml).toContain('https://tracker.test/pixel.png');
    expect(detail.attachments).toHaveLength(1);
    expect(detail.attachments[0].filename).toBe('doc.pdf');

    const blockedDetail = await service.getEmailById(userA, saved.emailId!, {
      blockRemoteImages: true,
    });
    expect(blockedDetail.bodyHtml).not.toContain('https://tracker.test/pixel.png');
  });

  it('soft deletes an email and hides it from subsequent list and get requests', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    const saved = await service.saveParsedEmail(makeSampleInput(20));
    await service.softDeleteEmail(userA, saved.emailId!);

    const list = await service.listEmails(userA, mailboxA, { limit: 10, folder: 'INBOX' });
    expect(list.items).toHaveLength(0);

    await expect(service.getEmailById(userA, saved.emailId!)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCode.EMAIL_NOT_FOUND,
    });
  });

  it('enforces ownership isolation for another user', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    const saved = await service.saveParsedEmail(makeSampleInput(30));

    await expect(
      service.listEmails(userB, mailboxA, { limit: 10, folder: 'INBOX' }),
    ).rejects.toMatchObject({ statusCode: 404, code: ErrorCode.MAILBOX_NOT_FOUND });

    await expect(service.getEmailById(userB, saved.emailId!)).rejects.toMatchObject({
      statusCode: 404,
      code: ErrorCode.MAILBOX_NOT_FOUND,
    });
  });

  it('returns folder-wise total, unread, and read counts excluding soft-deleted emails', async () => {
    const repo = createInMemoryEmailRepo();
    const service = new EmailService(repo, createMailboxServiceMock());

    const deleted = await service.saveParsedEmail(makeSampleInput(1, { folder: 'INBOX', isRead: false }));
    await service.saveMany([
      makeSampleInput(2, { folder: 'INBOX', isRead: false }),
      makeSampleInput(3, { folder: 'INBOX', isRead: true }),
      makeSampleInput(1, { folder: 'SPAM', isRead: false }),
      makeSampleInput(1, { folder: 'SENT', isRead: true }),
    ]);
    await service.softDeleteEmail(userA, deleted.emailId!);

    const counts = await service.getFolderCounts(userA, mailboxA);
    expect(counts).toEqual([
      { folder: 'INBOX', total: 2, unread: 1, read: 1 },
      { folder: 'SENT', total: 1, unread: 0, read: 1 },
      { folder: 'SPAM', total: 1, unread: 1, read: 0 },
    ]);
    expect(await service.getMaxUid(mailboxA, 'INBOX')).toBe(3);
  });
});
