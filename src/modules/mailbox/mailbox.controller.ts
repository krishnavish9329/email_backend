import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import { MailboxService } from './mailbox.service';
import { CreateMailboxInput, UpdateMailboxInput } from './mailbox.types';

export class MailboxController {
  constructor(private readonly mailboxService: MailboxService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const body = req.body as CreateMailboxInput;
    const mailbox = await this.mailboxService.createMailbox(userId, body);
    sendSuccess(res, mailbox, 201);
  };

  verify = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const mailbox = await this.mailboxService.verifyMailbox(userId, id);
    sendSuccess(res, mailbox);
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const mailboxes = await this.mailboxService.listMailboxes(userId);
    sendSuccess(res, mailboxes);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const body = req.body as UpdateMailboxInput;
    const mailbox = await this.mailboxService.updateMailbox(userId, id, body);
    sendSuccess(res, mailbox);
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const result = await this.mailboxService.deleteMailbox(userId, id);
    sendSuccess(res, result);
  };
}
