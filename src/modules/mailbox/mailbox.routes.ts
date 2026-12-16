import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware } from '../../common/middleware/auth.middleware';
import { mailboxVerifyRateLimiter } from '../../common/middleware/rate-limit.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { TokenService } from '../auth/token.service';
import { MailboxController } from './mailbox.controller';
import {
  createMailboxSchema,
  mailboxIdParamsSchema,
  updateMailboxSchema,
} from './mailbox.schemas';

export function createMailboxRouter(
  mailboxController: MailboxController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  router.use(authenticate);

  router.post(
    '/',
    validate({ body: createMailboxSchema }),
    asyncHandler(mailboxController.create),
  );

  router.post(
    '/:id/verify',
    mailboxVerifyRateLimiter,
    validate({ params: mailboxIdParamsSchema }),
    asyncHandler(mailboxController.verify),
  );

  router.get('/', asyncHandler(mailboxController.list));

  router.patch(
    '/:id',
    validate({ params: mailboxIdParamsSchema, body: updateMailboxSchema }),
    asyncHandler(mailboxController.update),
  );

  router.delete(
    '/:id',
    validate({ params: mailboxIdParamsSchema }),
    asyncHandler(mailboxController.delete),
  );

  return router;
}
