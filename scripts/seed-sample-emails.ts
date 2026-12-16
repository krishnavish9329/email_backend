import { pool } from '../src/config/db';
import { env } from '../src/config/env';
import { PgEmailRepository } from '../src/modules/email/email.repository';
import { SaveAttachmentInput, SaveParsedEmailInput } from '../src/modules/email/email.types';
import { PgMailboxRepository } from '../src/modules/mailbox/mailbox.repository';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveMailboxId(): string {
  const args = process.argv.slice(2);
  const flagIndex = args.indexOf('--mailbox');
  const fromFlag = flagIndex !== -1 ? args[flagIndex + 1] : undefined;
  const candidate = fromFlag ?? args[0] ?? process.env.MAILBOX_ID ?? '';

  if (!UUID_REGEX.test(candidate)) {
    throw new Error(
      'Valid mailbox UUID is required. Usage: npm run seed:emails -- --mailbox <mailbox-uuid>',
    );
  }
  return candidate;
}

function buildSampleEmails(mailboxId: string, recipientEmail: string): SaveParsedEmailInput[] {
  const senders = [
    { name: 'GitHub Notifications', address: 'notifications@github.com' },
    { name: 'Stripe Billing', address: 'billing@stripe.com' },
    { name: 'Alice Johnson', address: 'alice.johnson@example.com' },
    { name: 'Bob Smith', address: 'bob.smith@example.com' },
    { name: 'Cloud Alerts', address: 'alerts@cloud.example.com' },
  ];

  const subjects = [
    'Weekly Project Digest',
    'Invoice #INV-2026-0042 Ready',
    'Design Review Feedback',
    'Security Alert: New Login Detected',
    'Q4 Roadmap Planning Notes',
  ];

  const now = Date.now();
  const emails: SaveParsedEmailInput[] = [];

  for (let i = 1; i <= 50; i += 1) {
    const sender = senders[(i - 1) % senders.length];
    const baseSubject = subjects[(i - 1) % subjects.length];
    const isRead = i % 3 === 0;
    const isStarred = i % 7 === 0;
    const hasAttachments = i % 4 === 0;
    const hasXss = i % 5 === 0;

    const attachments: SaveAttachmentInput[] = hasAttachments
      ? [
          {
            filename: `report-${i}.pdf`,
            mimeType: 'application/pdf',
            size: 1024 * (10 + i),
            partId: '2',
            contentId: null,
          },
          {
            filename: `preview-${i}.png`,
            mimeType: 'image/png',
            size: 4096 + i * 100,
            partId: '3',
            contentId: `cid-preview-${i}@sample.local`,
          },
        ]
      : [];

    const bodyHtml = hasXss
      ? `<div>
          <h2>${baseSubject} (#${i})</h2>
          <p>Hello, here is sample email #${i} with unsafe markup for sanitization testing.</p>
          <script>alert('xss-${i}')</script>
          <img src="https://example.com/pixel-${i}.png" onerror="alert('img-xss')" alt="Tracker" />
          <p><a href="javascript:alert('link-xss')">Suspicious Link</a> | <a href="https://example.com/docs">Safe Docs</a></p>
          <iframe src="https://evil.example.com/frame"></iframe>
        </div>`
      : `<div>
          <h2>${baseSubject} (#${i})</h2>
          <p>Hello, this is sample email #${i} from ${sender.name}.</p>
          <p>Everything looks good for the upcoming release.</p>
        </div>`;

    const bodyText = `${baseSubject} (#${i})\n\nHello, this is sample email #${i} from ${sender.name}.`;

    emails.push({
      mailboxId,
      folder: 'INBOX',
      uid: 1000 + i,
      messageId: `<sample-${mailboxId}-${i}@seed.local>`,
      fromName: sender.name,
      fromAddress: sender.address,
      toAddresses: [{ name: '', address: recipientEmail }],
      ccAddresses: i % 6 === 0 ? [{ name: 'Team', address: 'team@example.com' }] : [],
      subject: `${baseSubject} #${i}`,
      snippet: `Sample email #${i} from ${sender.name} — ${baseSubject}`,
      bodyText,
      bodyHtml,
      date: new Date(now - i * 15 * 60 * 1000),
      isRead,
      isStarred,
      attachments,
    });
  }

  return emails;
}

async function main(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    console.error('Refusing to run seed-sample-emails in production environment.');
    process.exit(1);
  }

  const mailboxId = resolveMailboxId();
  const mailboxRepo = new PgMailboxRepository(pool);
  const mailbox = await mailboxRepo.findById(mailboxId);

  if (!mailbox) {
    throw new Error(`Mailbox "${mailboxId}" not found.`);
  }

  const emailRepo = new PgEmailRepository(pool);
  const sampleEmails = buildSampleEmails(mailbox.id, mailbox.emailAddress);
  const result = await emailRepo.saveManyIdempotent(sampleEmails);

  console.log(
    `Sample email seed complete for mailbox ${mailbox.id} (${mailbox.emailAddress}): inserted=${result.insertedCount}, skipped=${result.skippedCount}`,
  );
}

main()
  .catch((err: unknown) => {
    console.error('Failed to seed sample emails:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
