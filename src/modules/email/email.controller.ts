import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import { EmailService } from './email.service';
import { ListEmailsQuery, UpdateEmailFlagsInput } from './email.types';

export class EmailController {
  constructor(private readonly emailService: EmailService) {}

  listByMailbox = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id: mailboxId } = req.params as { id: string };
    const query = req.query as unknown as ListEmailsQuery;
    const result = await this.emailService.listEmails(userId, mailboxId, query);
    sendSuccess(res, result);
  };

  listFolders = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id: mailboxId } = req.params as { id: string };
    const folders = await this.emailService.getFolderCounts(userId, mailboxId);
    sendSuccess(res, folders);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const { blockRemoteImages } = req.query as unknown as { blockRemoteImages?: boolean };
    const email = await this.emailService.getEmailById(userId, id, { blockRemoteImages });
    sendSuccess(res, email);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const body = req.body as UpdateEmailFlagsInput;
    const updated = await this.emailService.updateEmailFlags(userId, id, body);
    sendSuccess(res, updated);
  };

  delete = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id } = req.params as { id: string };
    const result = await this.emailService.softDeleteEmail(userId, id);
    sendSuccess(res, result);
  };
}
