import { EmailAddress } from '../email/email.types';

export type RecipientInput = string | { name?: string; address: string };

export interface SendEmailInput {
  to: RecipientInput[];
  cc?: RecipientInput[];
  bcc?: RecipientInput[];
  subject: string;
  text?: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
}

export interface SendEmailResult {
  mailboxId: string;
  messageId: string;
  from: string;
  to: EmailAddress[];
  cc: EmailAddress[];
  bccCount: number;
  subject: string;
  sentAt: Date;
  savedEmailId: string | null;
}
