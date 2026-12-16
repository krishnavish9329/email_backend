import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware, requireRoles } from '../../common/middleware/auth.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { Role } from '../../config/constants';
import { TokenService } from '../auth/token.service';
import { ProviderController } from './provider.controller';
import {
  createProviderSchema,
  providerIdParamsSchema,
  providerSlugParamsSchema,
  resolveProviderQuerySchema,
  updateProviderSchema,
} from './provider.schemas';

export function createProviderRouter(
  providerController: ProviderController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  // Authenticated user routes
  router.get('/', authenticate, asyncHandler(providerController.list));

  router.get(
    '/resolve',
    authenticate,
    validate({ query: resolveProviderQuerySchema }),
    asyncHandler(providerController.resolve),
  );

  router.get(
    '/:slug',
    authenticate,
    validate({ params: providerSlugParamsSchema }),
    asyncHandler(providerController.getBySlug),
  );

  // Create provider (allowed for authenticated users and admins)
  router.post(
    '/',
    authenticate,
    validate({ body: createProviderSchema }),
    asyncHandler(providerController.create),
  );

  // Admin-only management routes
  router.patch(
    '/:id',
    authenticate,
    requireRoles(Role.ADMIN),
    validate({ params: providerIdParamsSchema, body: updateProviderSchema }),
    asyncHandler(providerController.update),
  );

  router.delete(
    '/:id',
    authenticate,
    requireRoles(Role.ADMIN),
    validate({ params: providerIdParamsSchema }),
    asyncHandler(providerController.remove),
  );

  return router;
}
