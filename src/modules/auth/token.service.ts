import crypto from 'crypto';
import jwt, { SignOptions } from 'jsonwebtoken';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { Role } from '../../config/constants';
import { env } from '../../config/env';
import { AccessTokenPayload, RefreshTokenPayload } from './auth.types';

export class TokenService {
  /**
   * Signs a short-lived JWT access token for an authenticated user.
   */
  signAccessToken(userId: string, username: string, roles: Role[]): string {
    const payload: AccessTokenPayload = {
      sub: userId,
      username,
      roles,
      type: 'access',
    };

    const options: SignOptions = {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
    };

    return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
  }

  /**
   * Signs a rotating JWT refresh token bound to a token family.
   */
  signRefreshToken(userId: string, familyId: string): { token: string; jti: string } {
    const jti = crypto.randomUUID();
    const payload: RefreshTokenPayload = {
      sub: userId,
      jti,
      familyId,
      type: 'refresh',
    };

    const options: SignOptions = {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN as SignOptions['expiresIn'],
    };

    const token = jwt.sign(payload, env.JWT_REFRESH_SECRET, options);
    return { token, jti };
  }

  /**
   * Verifies a JWT access token and returns its typed payload.
   */
  verifyAccessToken(token: string): AccessTokenPayload {
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
      if (decoded.type !== 'access' || !decoded.sub) {
        throw AppError.unauthorized('Invalid access token', ErrorCode.INVALID_TOKEN);
      }
      return decoded;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err instanceof jwt.TokenExpiredError) {
        throw AppError.unauthorized('Access token expired', ErrorCode.TOKEN_EXPIRED);
      }
      throw AppError.unauthorized('Invalid access token', ErrorCode.INVALID_TOKEN);
    }
  }

  /**
   * Verifies a JWT refresh token and returns its typed payload.
   */
  verifyRefreshToken(token: string): RefreshTokenPayload {
    try {
      const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
      if (decoded.type !== 'refresh' || !decoded.sub || !decoded.familyId) {
        throw AppError.unauthorized('Invalid refresh token', ErrorCode.INVALID_TOKEN);
      }
      return decoded;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      if (err instanceof jwt.TokenExpiredError) {
        throw AppError.unauthorized('Refresh token expired', ErrorCode.TOKEN_EXPIRED);
      }
      throw AppError.unauthorized('Invalid refresh token', ErrorCode.INVALID_TOKEN);
    }
  }
}
