import { NextFunction, Request, RequestHandler, Response } from 'express';
import { Role } from '../../config/constants';
import { TokenService } from '../../modules/auth/token.service';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-codes';

export interface AuthenticatedUser {
  id: string;
  username: string;
  roles: Role[];
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

/**
 * Creates a middleware that verifies the Bearer JWT access token and populates req.user.
 */
export function createAuthMiddleware(tokenService: TokenService): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(AppError.unauthorized('Missing or invalid authorization header', ErrorCode.UNAUTHORIZED));
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      next(AppError.unauthorized('Missing bearer token', ErrorCode.UNAUTHORIZED));
      return;
    }

    try {
      const payload = tokenService.verifyAccessToken(token);
      req.user = {
        id: payload.sub,
        username: payload.username,
        roles: payload.roles,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Role-based access control middleware. Requires at least one matching role.
 */
export function requireRoles(...allowedRoles: Role[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication required', ErrorCode.UNAUTHORIZED));
      return;
    }

    const hasRole = req.user.roles.some((role) => allowedRoles.includes(role));
    if (!hasRole) {
      next(AppError.forbidden('Insufficient permissions', ErrorCode.FORBIDDEN));
      return;
    }

    next();
  };
}
