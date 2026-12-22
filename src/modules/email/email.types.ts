export interface EmailAddress {
  name: string;
  address: string;
}

export interface AttachmentRecord {
  id: string;
  emailId: string;
  filename: string;
  mimeType: string;
  size: number;
  partId: string;
  contentId: string | null;
}

export interface AttachmentDto {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  partId: string;
  contentId: string | null;
}

export interface SaveAttachmentInput {
  filename: string;
  mimeType: string;
  size: number;
  partId: string;
  contentId?: string | null;
}

export interface SaveParsedEmailInput {
  mailboxId: string;
  folder: string;
  uid: number;
  messageId: string;
  fromName: string;
  fromAddress: string;
  toAddresses: EmailAddress[];
  ccAddresses: EmailAddress[];
  subject: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string;
  date: Date;
  isRead?: boolean;
  isStarred?: boolean;
  attachments?: SaveAttachmentInput[];
}

export interface EmailRecord {
  id: string;
  mailboxId: string;
  folder: string;
  uid: number;
  messageId: string;
  fromName: string;
  fromAddress: string;
  toAddresses: EmailAddress[];
  ccAddresses: EmailAddress[];
  subject: string;
  snippet: string;
  bodyText: string;
  bodyHtml: string;
  date: Date;
  isRead: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  isDeleted: boolean;
  createdAt: Date;
}

export interface EmailListItemDto {
  id: string;
  mailboxId: string;
  folder: string;
  uid: number;
  messageId: string;
  fromName: string;
  fromAddress: string;
  toAddresses: EmailAddress[];
  ccAddresses: EmailAddress[];
  subject: string;
  snippet: string;
  date: Date;
  isRead: boolean;
  isStarred: boolean;
  hasAttachments: boolean;
  createdAt: Date;
}

export interface EmailDetailDto extends EmailListItemDto {
  bodyText: string;
  bodyHtml: string;
  attachments: AttachmentDto[];
}

export interface EmailCursor {
  date: Date;
  id: string;
}

export interface ListEmailsQuery {
  limit: number;
  cursor?: string;
  folder: string;
  unread?: boolean;
  q?: string;
}

export interface PaginatedEmailsResult {
  items: EmailListItemDto[];
  nextCursor: string | null;
}

export interface UpdateEmailFlagsInput {
  isRead?: boolean;
  isStarred?: boolean;
}

export interface SaveEmailResult {
  inserted: boolean;
  emailId: string | null;
}

export interface SaveManyEmailsResult {
  insertedCount: number;
  skippedCount: number;
}

export interface FolderCountDto {
  folder: string;
  total: number;
  unread: number;
  read: number;
}
