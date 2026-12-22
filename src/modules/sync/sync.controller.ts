import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import { SyncService } from './sync.service';
import { SyncMailboxInput } from './sync.types';

export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  syncMailbox = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id: mailboxId } = req.params as { id: string };
    const body = (req.body ?? {}) as SyncMailboxInput;
    const result = await this.syncService.syncMailbox(userId, mailboxId, body);
    sendSuccess(res, result);
  };
}
