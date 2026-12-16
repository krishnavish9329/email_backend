import { Request, Response } from 'express';
import { sendSuccess } from '../../common/errors/error-handler';
import {
  RegisterProfileInput,
  RegisterResendLinkInput,
  RegisterSetPasswordInput,
  RegisterStartInput,
  RegisterVerifyLinkInput,
  RegisterVerifyOtpInput,
} from './auth.schemas';
import { RegisterService } from './register.service';

export class RegisterController {
  constructor(private readonly registerService: RegisterService) {}

  start = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.startRegistration(req.body as RegisterStartInput);
    sendSuccess(res, result, 200);
  };

  resendLink = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.resendLink(req.body as RegisterResendLinkInput);
    sendSuccess(res, result, 200);
  };

  verifyLink = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.verifyLink(req.body as RegisterVerifyLinkInput);
    sendSuccess(res, result, 200);
  };

  submitProfile = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.submitProfile(req.body as RegisterProfileInput);
    sendSuccess(res, result, 200);
  };

  verifyOtp = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.verifyOtp(req.body as RegisterVerifyOtpInput);
    sendSuccess(res, result, 200);
  };

  setPassword = async (req: Request, res: Response): Promise<void> => {
    const result = await this.registerService.setPassword(req.body as RegisterSetPasswordInput);
    sendSuccess(res, result, 201);
  };
}
