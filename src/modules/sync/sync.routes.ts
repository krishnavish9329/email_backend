import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { TokenService } from '../auth/token.service';
import { SyncController } from './sync.controller';
import { syncMailboxBodySchema, syncMailboxParamsSchema } from './sync.schemas';

export function createSyncRouter(
  syncController: SyncController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  router.use(authenticate);

  router.post(
    '/mailboxes/:id/sync',
    validate({ params: syncMailboxParamsSchema, body: syncMailboxBodySchema }),
    asyncHandler(syncController.syncMailbox),
  );

  return router;
}
