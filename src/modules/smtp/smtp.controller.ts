import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import { SmtpService } from './smtp.service';
import { SendEmailInput } from './smtp.types';

export class SmtpController {
  constructor(private readonly smtpService: SmtpService) {}

  sendEmail = async (req: Request, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const { id: mailboxId } = req.params as { id: string };
    const body = req.body as SendEmailInput;
    const result = await this.smtpService.sendEmail(userId, mailboxId, body);
    sendSuccess(res, result, 201);
  };
}
