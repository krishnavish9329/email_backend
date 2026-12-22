export const DEFAULT_SYNC_FOLDERS = ['INBOX', 'SENT', 'SPAM', 'TRASH'] as const;

export type SyncFolderName = 'INBOX' | 'SENT' | 'SPAM' | 'TRASH' | 'DRAFTS';

export interface SyncMailboxInput {
  folders?: SyncFolderName[];
  limit?: number;
}

export interface FolderSyncSummary {
  folder: string;
  fetchedCount: number;
  insertedCount: number;
  skippedCount: number;
}

export interface SyncMailboxResult {
  mailboxId: string;
  syncedAt: Date;
  totalInserted: number;
  totalSkipped: number;
  folders: FolderSyncSummary[];
}
