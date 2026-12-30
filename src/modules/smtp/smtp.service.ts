import crypto from 'crypto';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { MailVerifyError } from '../../common/mail/imap-verify';
import { sendSmtpMail, SmtpSendParams, SmtpSendResult } from '../../common/mail/smtp-send';
import { EmailService } from '../email/email.service';
import { EmailAddress } from '../email/email.types';
import { MailboxService } from '../mailbox/mailbox.service';
import { MailboxStatus } from '../mailbox/mailbox.types';
import { ProviderService } from '../provider/provider.service';
import { RecipientInput, SendEmailInput, SendEmailResult } from './smtp.types';

export type SmtpSenderFn = (params: SmtpSendParams) => Promise<SmtpSendResult>;

function normalizeRecipients(list: RecipientInput[] = []): EmailAddress[] {
  return list.map((item) =>
    typeof item === 'string'
      ? { name: '', address: item.trim().toLowerCase() }
      : { name: item.name?.trim() ?? '', address: item.address.trim().toLowerCase() },
  );
}

function buildSnippet(text?: string, html?: string): string {
  const raw = text || (html ? html.replace(/<[^>]+>/g, ' ') : '');
  return raw.replace(/\s+/g, ' ').trim().slice(0, 200);
}

function generateLocalSentUid(): number {
  return -(crypto.randomInt(1, 2_000_000_000));
}

function toSafeSmtpErrorMessage(err: unknown): string {
  if (err instanceof MailVerifyError) {
    switch (err.code) {
      case 'AUTH_FAILED':
        return 'SMTP authentication failed. Please re-verify your mailbox app password';
      case 'TIMEOUT':
        return 'SMTP connection timed out while sending email. Please try again';
      case 'NETWORK':
        return 'Unable to connect securely to the SMTP server';
    }
  }
  return 'Failed to send email through the SMTP server';
}

export class SmtpService {
  constructor(
    private readonly mailboxService: MailboxService,
    private readonly providerService: ProviderService,
    private readonly emailService: EmailService,
    private readonly smtpSender: SmtpSenderFn = sendSmtpMail,
  ) {}

  /**
   * Sends an email (supporting To, CC, and BCC) from a verified mailbox owned by the user
   * and stores a local copy in the SENT folder.
   */
  async sendEmail(
    userId: string,
    mailboxId: string,
    input: SendEmailInput,
  ): Promise<SendEmailResult> {
    const mailbox = await this.mailboxService.assertOwnership(userId, mailboxId);
    if (mailbox.status !== MailboxStatus.VERIFIED) {
      throw AppError.badRequest(
        'Mailbox must be verified before sending emails',
        ErrorCode.MAILBOX_NOT_VERIFIED,
      );
    }

    const creds = await this.mailboxService.getDecryptedCredentials(mailboxId);
    const connectionConfig = await this.providerService.getConnectionConfig(
      creds.providerSlug,
      creds.incomingProtocol,
    );

    const to = normalizeRecipients(input.to);
    const cc = normalizeRecipients(input.cc);
    const bcc = normalizeRecipients(input.bcc);

    let sendResult: SmtpSendResult;
    try {
      sendResult = await this.smtpSender({
        host: connectionConfig.smtp.host,
        port: connectionConfig.smtp.port,
        security: connectionConfig.smtp.security,
        user: creds.emailAddress,
        pass: creds.password,
        fromName: mailbox.displayName,
        fromAddress: creds.emailAddress,
        to,
        cc,
        bcc,
        subject: input.subject,
        text: input.text,
        html: input.html,
        inReplyTo: input.inReplyTo,
        references: input.references,
      });
    } catch (err) {
      const safeMessage = toSafeSmtpErrorMessage(err);
      if (err instanceof MailVerifyError && err.code === 'AUTH_FAILED') {
        await this.mailboxService.markStatus(mailboxId, MailboxStatus.FAILED, safeMessage);
      }
      throw AppError.badRequest(safeMessage, ErrorCode.SMTP_SEND_FAILED);
    }

    const sentAt = new Date();
    const saved = await this.emailService.saveParsedEmail({
      mailboxId,
      folder: 'SENT',
      uid: generateLocalSentUid(),
      messageId: sendResult.messageId,
      fromName: mailbox.displayName ?? '',
      fromAddress: creds.emailAddress,
      toAddresses: to,
      ccAddresses: cc,
      subject: input.subject,
      snippet: buildSnippet(input.text, input.html),
      bodyText: input.text ?? '',
      bodyHtml: input.html ?? '',
      date: sentAt,
      isRead: true,
      isStarred: false,
    });

    return {
      mailboxId,
      messageId: sendResult.messageId,
      from: creds.emailAddress,
      to,
      cc,
      bccCount: bcc.length,
      subject: input.subject,
      sentAt,
      savedEmailId: saved.emailId,
    };
  }
}
