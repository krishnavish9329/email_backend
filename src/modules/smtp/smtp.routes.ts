import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { TokenService } from '../auth/token.service';
import { SmtpController } from './smtp.controller';
import { sendEmailBodySchema, sendEmailParamsSchema } from './smtp.schemas';

export function createSmtpRouter(
  smtpController: SmtpController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  router.use(authenticate);

  router.post(
    '/mailboxes/:id/send',
    validate({ params: sendEmailParamsSchema, body: sendEmailBodySchema }),
    asyncHandler(smtpController.sendEmail),
  );

  return router;
}
