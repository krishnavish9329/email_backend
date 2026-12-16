import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/async-handler';
import { createAuthMiddleware, requireRoles } from '../../common/middleware/auth.middleware';
import { authRateLimiter, loginIpRateLimiter } from '../../common/middleware/rate-limit.middleware';
import { validate } from '../../common/middleware/validate.middleware';
import { Role } from '../../config/constants';
import {
  approveDeviceSchema,
  loginBodySchema,
  registerProfileSchema,
  registerResendLinkSchema,
  registerSetPasswordSchema,
  registerStartSchema,
  registerVerifyLinkSchema,
  registerVerifyOtpSchema,
} from './auth.schemas';
import { LoginController } from './login.controller';
import { RegisterController } from './register.controller';
import { TokenService } from './token.service';

export function createAuthRouter(
  registerController: RegisterController,
  loginController: LoginController,
  tokenService: TokenService,
): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(tokenService);

  // Registration routes
  router.post(
    '/register/start',
    authRateLimiter,
    validate({ body: registerStartSchema }),
    asyncHandler(registerController.start),
  );

  router.post(
    '/register/resend-link',
    authRateLimiter,
    validate({ body: registerResendLinkSchema }),
    asyncHandler(registerController.resendLink),
  );

  router.post(
    '/register/verify-link',
    authRateLimiter,
    validate({ body: registerVerifyLinkSchema }),
    asyncHandler(registerController.verifyLink),
  );

  router.post(
    '/register/profile',
    authRateLimiter,
    validate({ body: registerProfileSchema }),
    asyncHandler(registerController.submitProfile),
  );

  router.post(
    '/register/verify-otp',
    authRateLimiter,
    validate({ body: registerVerifyOtpSchema }),
    asyncHandler(registerController.verifyOtp),
  );

  router.post(
    '/register/set-password',
    authRateLimiter,
    validate({ body: registerSetPasswordSchema }),
    asyncHandler(registerController.setPassword),
  );

  // Login & session routes
  router.post(
    '/login/jwt',
    loginIpRateLimiter,
    validate({ body: loginBodySchema }),
    asyncHandler(loginController.login),
  );

  router.post('/refresh', authRateLimiter, asyncHandler(loginController.refresh));
  router.post('/logout', asyncHandler(loginController.logout));
  router.get('/me', authenticate, asyncHandler(loginController.me));

  // Admin device approval endpoint
  router.post(
    '/devices/approve',
    authenticate,
    requireRoles(Role.ADMIN),
    validate({ body: approveDeviceSchema }),
    asyncHandler(loginController.approveDevice),
  );

  return router;
}
