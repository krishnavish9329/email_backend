import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { TokenService } from '../auth/token.service';
import { EmailController } from './email.controller';
import {
  emailIdParamsSchema,
  getEmailQuerySchema,
  listEmailsQuerySchema,
  mailboxEmailsParamsSchema,
  updateEmailSchema,
} from './email.schemas';

export function createEmailRouter(
  emailController: EmailController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  router.use(authenticate);

  router.get(
    '/mailboxes/:id/emails',
    validate({ params: mailboxEmailsParamsSchema, query: listEmailsQuerySchema }),
    asyncHandler(emailController.listByMailbox),
  );

  router.get(
    '/mailboxes/:id/folders',
    validate({ params: mailboxEmailsParamsSchema }),
    asyncHandler(emailController.listFolders),
  );

  router.get(
    '/emails/:id',
    validate({ params: emailIdParamsSchema, query: getEmailQuerySchema }),
    asyncHandler(emailController.getById),
  );

  router.patch(
    '/emails/:id',
    validate({ params: emailIdParamsSchema, body: updateEmailSchema }),
    asyncHandler(emailController.update),
  );

  router.delete(
    '/emails/:id',
    validate({ params: emailIdParamsSchema }),
    asyncHandler(emailController.delete),
  );

  return router;
}
