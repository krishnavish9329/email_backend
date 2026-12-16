import { CookieOptions, Request, Response } from 'express';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { sendSuccess } from '../../common/errors/error-handler';
import {
  CUSTOM_INFO_HEADER,
  REFRESH_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
} from '../../config/constants';
import { env } from '../../config/env';
import { ApproveDeviceInput, LoginBodyInput } from './auth.schemas';
import { LoginChallengeError, LoginService } from './login.service';

export class LoginController {
  constructor(private readonly loginService: LoginService) {}

  login = async (req: Request, res: Response): Promise<void> => {
    const body = req.body as LoginBodyInput;
    let encryptedPayload = body.loginRequest;

    if (!encryptedPayload && env.LEGACY_QUERY_LOGIN && typeof req.query.loginRequest === 'string') {
      encryptedPayload = req.query.loginRequest;
    }

    if (!encryptedPayload) {
      throw AppError.badRequest('loginRequest is required', ErrorCode.INVALID_LOGIN_PAYLOAD);
    }

    const userAgent = req.header('user-agent') ?? null;

    try {
      const result = await this.loginService.login(encryptedPayload, body.otp, userAgent);

      res.cookie(REFRESH_TOKEN_COOKIE_NAME, result.refreshToken, this.getRefreshCookieOptions());
      sendSuccess(res, {
        id: result.id,
        accessToken: result.accessToken,
        username: result.username,
        roles: result.roles,
      });
    } catch (err) {
      if (err instanceof LoginChallengeError) {
        res.setHeader(CUSTOM_INFO_HEADER, err.customInfo);
      }
      throw err;
    }
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME] as string | undefined;
    if (!rawRefreshToken) {
      throw AppError.unauthorized('Refresh token missing', ErrorCode.INVALID_TOKEN);
    }

    const result = await this.loginService.refresh(rawRefreshToken);
    res.cookie(REFRESH_TOKEN_COOKIE_NAME, result.refreshToken, this.getRefreshCookieOptions());
    sendSuccess(res, { accessToken: result.accessToken });
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = req.cookies?.[REFRESH_TOKEN_COOKIE_NAME] as string | undefined;
    const result = await this.loginService.logout(rawRefreshToken);
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, this.getRefreshCookieOptions());
    sendSuccess(res, result);
  };

  me = async (req: Request, res: Response): Promise<void> => {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required', ErrorCode.UNAUTHORIZED);
    }
    sendSuccess(res, req.user);
  };

  approveDevice = async (req: Request, res: Response): Promise<void> => {
    const { username, ipAddress } = req.body as ApproveDeviceInput;
    const result = await this.loginService.approveDevice(username, ipAddress);
    sendSuccess(res, result);
  };

  private getRefreshCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: REFRESH_TOKEN_TTL_MS,
      path: '/',
    };
  }
}
