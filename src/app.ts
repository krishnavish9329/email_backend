import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { AppError } from './common/errors/app-error';
import { ErrorCode } from './common/errors/error-codes';
import { errorHandler, sendSuccess } from './common/errors/error-handler';
import { logger } from './common/logger/logger';
import { NodemailerSystemMailer } from './common/mailer/mailer';
import { asyncHandler } from './common/middleware/async-handler';
import { generalRateLimiter, loginIpRateLimiter } from './common/middleware/rate-limit.middleware';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { validate } from './common/middleware/validate.middleware';
import {
  BODY_SIZE_LIMIT,
  CUSTOM_INFO_HEADER,
  REQUEST_ID_HEADER,
} from './config/constants';
import { env } from './config/env';
import { pool } from './config/db';
import { createAuthRouter } from './modules/auth/auth.routes';
import { loginBodySchema } from './modules/auth/auth.schemas';
import { LoginController } from './modules/auth/login.controller';
import { PgLoginRepository } from './modules/auth/login.repository';
import { LoginService } from './modules/auth/login.service';
import { RegisterController } from './modules/auth/register.controller';
import { PgRegisterRepository } from './modules/auth/register.repository';
import { RegisterService } from './modules/auth/register.service';
import { TokenService } from './modules/auth/token.service';
import { ProviderController } from './modules/provider/provider.controller';
import { PgProviderRepository } from './modules/provider/provider.repository';
import { createProviderRouter } from './modules/provider/provider.routes';
import { ProviderService } from './modules/provider/provider.service';
import { MailboxController } from './modules/mailbox/mailbox.controller';
import { PgMailboxRepository } from './modules/mailbox/mailbox.repository';
import { createMailboxRouter } from './modules/mailbox/mailbox.routes';
import { MailboxService } from './modules/mailbox/mailbox.service';
import { EmailController } from './modules/email/email.controller';
import { PgEmailRepository } from './modules/email/email.repository';
import { createEmailRouter } from './modules/email/email.routes';
import { EmailService } from './modules/email/email.service';
import { SyncController } from './modules/sync/sync.controller';
import { createSyncRouter } from './modules/sync/sync.routes';
import { SyncService } from './modules/sync/sync.service';
import { SmtpController } from './modules/smtp/smtp.controller';
import { createSmtpRouter } from './modules/smtp/smtp.routes';
import { SmtpService } from './modules/smtp/smtp.service';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  const allowedOrigins = new Set<string>([
    env.FRONTEND_URL.replace(/\/+$/, ''),
    ...env.CORS_ORIGINS,
  ]);

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, '');
        if (allowedOrigins.has(normalized)) {
          callback(null, true);
          return;
        }
        callback(AppError.forbidden('Origin not allowed by CORS', ErrorCode.FORBIDDEN));
      },
      credentials: true,
      exposedHeaders: [CUSTOM_INFO_HEADER, REQUEST_ID_HEADER],
    }),
  );
  app.use(express.json({ limit: BODY_SIZE_LIMIT }));
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      customProps: (req) => ({ requestId: req.requestId }),
      serializers: {
        req: (req) => ({
          method: req.method,
          url: req.url,
        }),
        res: (res) => ({
          statusCode: res.statusCode,
        }),
        err: (err) =>
          err.message?.startsWith('failed with status code')
            ? undefined
            : { type: err.name, message: err.message },
      },
      customSuccessMessage: (req, res, responseTime) =>
        `${req.method} ${req.url} -> ${res.statusCode} (${Math.round(responseTime)}ms)`,
      customErrorMessage: (req, res, err) =>
        `${req.method} ${req.url} -> ${res.statusCode}: ${err.message}`,
    }),
  );
  app.use(generalRateLimiter);

  // Health & readiness endpoints
  app.get('/health', (_req: Request, res: Response) => {
    sendSuccess(res, { status: 'ok' });
  });

  app.get(
    '/ready',
    asyncHandler(async (_req: Request, res: Response) => {
      await pool.query('SELECT 1');
      sendSuccess(res, { status: 'ready', database: 'connected' });
    }),
  );

  // Dependency wiring for Auth module
  const mailer = new NodemailerSystemMailer();
  const tokenService = new TokenService();
  const registerRepo = new PgRegisterRepository(pool);
  const loginRepo = new PgLoginRepository(pool);

  const registerService = new RegisterService(registerRepo, mailer);
  const loginService = new LoginService(loginRepo, tokenService, mailer);

  const registerController = new RegisterController(registerService);
  const loginController = new LoginController(loginService);

  const authRouter = createAuthRouter(registerController, loginController, tokenService);
  app.use('/auth', authRouter);

  // Dependency wiring for Provider module
  const providerRepo = new PgProviderRepository(pool);
  const providerService = new ProviderService(providerRepo);
  const providerController = new ProviderController(providerService);
  const providerRouter = createProviderRouter(providerController, tokenService);
  app.use('/providers', providerRouter);

  // Dependency wiring for Mailbox module
  const mailboxRepo = new PgMailboxRepository(pool);
  const mailboxService = new MailboxService(mailboxRepo, providerService);
  const mailboxController = new MailboxController(mailboxService);
  const mailboxRouter = createMailboxRouter(mailboxController, tokenService);
  app.use('/mailboxes', mailboxRouter);

  // Dependency wiring for Email module
  const emailRepo = new PgEmailRepository(pool);
  const emailService = new EmailService(emailRepo, mailboxService);
  const emailController = new EmailController(emailService);
  const emailRouter = createEmailRouter(emailController, tokenService);
  app.use('/', emailRouter);

  // Dependency wiring for Sync module
  const syncService = new SyncService(mailboxService, providerService, emailService);
  const syncController = new SyncController(syncService);
  const syncRouter = createSyncRouter(syncController, tokenService);
  app.use('/', syncRouter);

  // Dependency wiring for SMTP module
  const smtpService = new SmtpService(mailboxService, providerService, emailService);
  const smtpController = new SmtpController(smtpService);
  const smtpRouter = createSmtpRouter(smtpController, tokenService);
  app.use('/', smtpRouter);

  // Backward-compatible alias for login endpoint
  app.post(
    '/login/jwt',
    loginIpRateLimiter,
    validate({ body: loginBodySchema }),
    asyncHandler(loginController.login),
  );

  // 404 handler
  app.use((_req: Request, _res: Response) => {
    throw AppError.notFound('Route not found', ErrorCode.NOT_FOUND);
  });

  // Central error handler
  app.use(errorHandler);

  return app;
}
