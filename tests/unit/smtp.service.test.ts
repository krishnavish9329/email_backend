import { ErrorCode } from '../../src/common/errors/error-codes';
import { MailVerifyError } from '../../src/common/mail/imap-verify';
import { EmailProtocol, ProviderAuthType, SecurityProtocol } from '../../src/config/constants';
import { EmailService } from '../../src/modules/email/email.service';
import { MailboxService } from '../../src/modules/mailbox/mailbox.service';
import { MailboxStatus } from '../../src/modules/mailbox/mailbox.types';
import { ProviderService } from '../../src/modules/provider/provider.service';
import { SmtpSenderFn, SmtpService } from '../../src/modules/smtp/smtp.service';

describe('SmtpService', () => {
  const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const mailboxId = '11111111-1111-4111-8111-111111111111';

  function createMocks(status: MailboxStatus = MailboxStatus.VERIFIED) {
    const mailboxService = {
      assertOwnership: jest.fn(async () => ({
        id: mailboxId,
        userId,
        providerSlug: 'gmail',
        emailAddress: 'alice@gmail.com',
        displayName: 'Alice',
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
      saveParsedEmail: jest.fn(async () => ({
        inserted: true,
        emailId: 'sent-email-uuid',
      })),
    } as unknown as EmailService;

    return { mailboxService, providerService, emailService };
  }

  it('rejects sending from an unverified mailbox', async () => {
    const { mailboxService, providerService, emailService } = createMocks(MailboxStatus.PENDING);
    const sender = jest.fn() as unknown as SmtpSenderFn;
    const service = new SmtpService(mailboxService, providerService, emailService, sender);

    await expect(
      service.sendEmail(userId, mailboxId, {
        to: ['bob@example.com'],
        subject: 'Hello',
        text: 'Hi Bob',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.MAILBOX_NOT_VERIFIED,
    });
    expect(sender).not.toHaveBeenCalled();
  });

  it('sends email with to, cc, and bcc and saves a copy in SENT folder', async () => {
    const { mailboxService, providerService, emailService } = createMocks();
    const sender: SmtpSenderFn = jest.fn(async () => ({
      messageId: '<sent-1@gmail.com>',
      accepted: ['bob@example.com', 'carol@example.com', 'dave@example.com'],
      rejected: [],
    }));

    const service = new SmtpService(mailboxService, providerService, emailService, sender);
    const result = await service.sendEmail(userId, mailboxId, {
      to: [{ name: 'Bob', address: 'Bob@Example.com' }],
      cc: ['Carol@Example.com'],
      bcc: ['Dave@Example.com'],
      subject: 'Project Update',
      text: 'Plain update',
      html: '<p>HTML update</p>',
    });

    expect(sender).toHaveBeenCalledWith(
      expect.objectContaining({
        host: 'smtp.gmail.com',
        port: 465,
        security: SecurityProtocol.SSL,
        user: 'alice@gmail.com',
        pass: 'app-password',
        fromName: 'Alice',
        fromAddress: 'alice@gmail.com',
        to: [{ name: 'Bob', address: 'bob@example.com' }],
        cc: [{ name: '', address: 'carol@example.com' }],
        bcc: [{ name: '', address: 'dave@example.com' }],
        subject: 'Project Update',
      }),
    );

    expect(emailService.saveParsedEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        mailboxId,
        folder: 'SENT',
        messageId: '<sent-1@gmail.com>',
        toAddresses: [{ name: 'Bob', address: 'bob@example.com' }],
        ccAddresses: [{ name: '', address: 'carol@example.com' }],
        isRead: true,
      }),
    );

    expect(result).toMatchObject({
      mailboxId,
      messageId: '<sent-1@gmail.com>',
      from: 'alice@gmail.com',
      to: [{ name: 'Bob', address: 'bob@example.com' }],
      cc: [{ name: '', address: 'carol@example.com' }],
      bccCount: 1,
      subject: 'Project Update',
      savedEmailId: 'sent-email-uuid',
    });
  });

  it('marks mailbox FAILED and throws safe SMTP_SEND_FAILED on auth error', async () => {
    const { mailboxService, providerService, emailService } = createMocks();
    const sender: SmtpSenderFn = jest.fn(async () => {
      throw new MailVerifyError('AUTH_FAILED', 'RAW 535 AUTH ERROR');
    });

    const service = new SmtpService(mailboxService, providerService, emailService, sender);

    await expect(
      service.sendEmail(userId, mailboxId, {
        to: ['bob@example.com'],
        subject: 'Hello',
        text: 'Hi',
      }),
    ).rejects.toMatchObject({
      statusCode: 400,
      code: ErrorCode.SMTP_SEND_FAILED,
      message: 'SMTP authentication failed. Please re-verify your mailbox app password',
    });

    expect(mailboxService.markStatus).toHaveBeenCalledWith(
      mailboxId,
      MailboxStatus.FAILED,
      'SMTP authentication failed. Please re-verify your mailbox app password',
    );
  });
});
