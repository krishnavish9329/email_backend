import crypto from 'crypto';
import bcrypt from 'bcrypt';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { decryptLoginPayload } from '../../common/crypto/payload-crypto';
import { SystemMailer } from '../../common/mailer/mailer';
import { constantTimeEqual, randomOtp, sha256 } from '../../common/utils/token';
import {
  CustomInfoCode,
  LOGIN_LOCKOUT_DURATION_MS,
  LOGIN_MAX_FAILED_ATTEMPTS,
  LOGIN_OTP_MAX_ATTEMPTS,
  LOGIN_OTP_TTL_MS,
  REFRESH_TOKEN_TTL_MS,
  Role,
} from '../../config/constants';
import { env } from '../../config/env';
import { LoginResult } from './auth.types';
import { ILoginRepository } from './login.repository';
import { TokenService } from './token.service';

// Pre-computed bcrypt hash for constant-time comparison when user does not exist
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6y6/3iB/9R9W6O3mG6/3iB/9R9W6O3m';

export class LoginChallengeError extends AppError {
  public readonly customInfo: CustomInfoCode;

  constructor(
    message: string,
    statusCode: number,
    code: ErrorCode,
    customInfo: CustomInfoCode,
  ) {
    super(message, statusCode, code);
    this.customInfo = customInfo;
  }
}

export class LoginService {
  constructor(
    private readonly loginRepo: ILoginRepository,
    private readonly tokenService: TokenService,
    private readonly mailer: SystemMailer,
  ) {}

  /**
   * Authenticates a user using an encrypted loginRequest payload, enforcing lockout,
   * account expiry (403), device approval (001), and OTP challenges (002/003).
   */
  async login(
    encryptedLoginRequest: string,
    otp?: string,
    userAgent: string | null = null,
  ): Promise<LoginResult> {
    const { username, password, ipAddress } = decryptLoginPayload(
      encryptedLoginRequest,
      env.LOGIN_PASSPHRASE,
    );

    const user = await this.loginRepo.findUserByUsername(username);

    if (!user) {
      await bcrypt.compare(password, DUMMY_BCRYPT_HASH);
      throw AppError.unauthorized('Invalid username or password', ErrorCode.INVALID_CREDENTIALS);
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw AppError.tooManyRequests(
        'Account is temporarily locked due to repeated failed login attempts',
        ErrorCode.ACCOUNT_LOCKED,
      );
    }

    const passwordValid = await bcrypt.compare(password, user.passwordHash);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const lockedUntil =
        nextAttempts >= LOGIN_MAX_FAILED_ATTEMPTS
          ? new Date(Date.now() + LOGIN_LOCKOUT_DURATION_MS)
          : null;
      await this.loginRepo.updateLoginFailure(user.id, nextAttempts, lockedUntil);
      throw AppError.unauthorized('Invalid username or password', ErrorCode.INVALID_CREDENTIALS);
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await this.loginRepo.resetLoginFailures(user.id);
    }

    if (user.expiresAt && user.expiresAt.getTime() <= Date.now()) {
      throw new LoginChallengeError(
        'Account has expired',
        403,
        ErrorCode.ACCOUNT_EXPIRED,
        CustomInfoCode.ACCOUNT_EXPIRED,
      );
    }

    const device = await this.loginRepo.findDevice(user.id, ipAddress);
    if (!device || !device.isApproved) {
      await this.loginRepo.upsertDevice(user.id, ipAddress, userAgent, false);
      throw new LoginChallengeError(
        'Device access approval required',
        403,
        ErrorCode.DEVICE_APPROVAL_REQUIRED,
        CustomInfoCode.DEVICE_APPROVAL_REQUIRED,
      );
    }
    await this.loginRepo.touchDevice(device.id);

    if (!user.isVerified || user.requireOtp) {
      const customInfo = !user.isVerified
        ? CustomInfoCode.ACCOUNT_UNVERIFIED_OTP
        : CustomInfoCode.OTP_REQUIRED;

      if (!otp) {
        const generatedOtp = randomOtp();
        const otpHash = sha256(generatedOtp);
        const otpExpiresAt = new Date(Date.now() + LOGIN_OTP_TTL_MS);

        await this.loginRepo.saveLoginOtp(user.id, otpHash, otpExpiresAt);
        await this.mailer.sendLoginOtp(user.email, user.username, generatedOtp);

        throw new LoginChallengeError(
          'OTP verification required',
          403,
          ErrorCode.LOGIN_OTP_REQUIRED,
          customInfo,
        );
      }

      if (user.loginOtpAttempts >= LOGIN_OTP_MAX_ATTEMPTS) {
        throw AppError.tooManyRequests(
          'Maximum login OTP attempts exceeded',
          ErrorCode.OTP_MAX_ATTEMPTS,
        );
      }

      if (!user.loginOtpHash || !user.loginOtpExpiresAt) {
        throw AppError.badRequest('No active login OTP found', ErrorCode.OTP_INVALID);
      }

      if (user.loginOtpExpiresAt.getTime() <= Date.now()) {
        throw AppError.badRequest('Login OTP has expired', ErrorCode.OTP_EXPIRED);
      }

      if (!constantTimeEqual(sha256(otp), user.loginOtpHash)) {
        await this.loginRepo.incrementLoginOtpAttempts(user.id);
        throw AppError.badRequest('Invalid login OTP', ErrorCode.OTP_INVALID);
      }

      await this.loginRepo.clearLoginOtp(user.id);
    }

    const roles = user.roles.map((r) => r as unknown as Role);
    const accessToken = this.tokenService.signAccessToken(user.id, user.username, roles);
    const familyId = crypto.randomUUID();
    const { token: refreshToken } = this.tokenService.signRefreshToken(user.id, familyId);

    await this.loginRepo.createRefreshToken({
      userId: user.id,
      tokenHash: sha256(refreshToken),
      familyId,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });

    return {
      id: user.id,
      accessToken,
      refreshToken,
      username: user.username,
      roles,
    };
  }

  /**
   * Rotates a valid refresh token and issues a new access token.
   * Detects refresh token reuse and revokes the entire token family if detected.
   */
  async refresh(rawRefreshToken: string): Promise<{ accessToken: string; refreshToken: string }> {
    const payload = this.tokenService.verifyRefreshToken(rawRefreshToken);
    const tokenHash = sha256(rawRefreshToken);
    const stored = await this.loginRepo.findRefreshTokenByHash(tokenHash);

    if (!stored) {
      throw AppError.unauthorized('Invalid refresh token', ErrorCode.INVALID_TOKEN);
    }

    if (stored.revokedAt) {
      await this.loginRepo.revokeTokenFamily(stored.familyId);
      throw AppError.unauthorized(
        'Refresh token reuse detected; session revoked',
        ErrorCode.TOKEN_REUSE_DETECTED,
      );
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      throw AppError.unauthorized('Refresh token expired', ErrorCode.TOKEN_EXPIRED);
    }

    const user = await this.loginRepo.findUserById(payload.sub);
    if (!user) {
      throw AppError.unauthorized('User not found', ErrorCode.UNAUTHORIZED);
    }

    const roles = user.roles.map((r) => r as unknown as Role);
    const accessToken = this.tokenService.signAccessToken(user.id, user.username, roles);
    const { token: newRefreshToken } = this.tokenService.signRefreshToken(
      user.id,
      stored.familyId,
    );

    const newRecord = await this.loginRepo.createRefreshToken({
      userId: user.id,
      tokenHash: sha256(newRefreshToken),
      familyId: stored.familyId,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    });

    await this.loginRepo.revokeRefreshToken(stored.id, newRecord.id);

    return {
      accessToken,
      refreshToken: newRefreshToken,
    };
  }

  /**
   * Revokes the given refresh token on logout.
   */
  async logout(rawRefreshToken?: string): Promise<{ message: string }> {
    if (rawRefreshToken) {
      const tokenHash = sha256(rawRefreshToken);
      const stored = await this.loginRepo.findRefreshTokenByHash(tokenHash);
      if (stored && !stored.revokedAt) {
        await this.loginRepo.revokeRefreshToken(stored.id);
      }
    }

    return { message: 'Logged out successfully' };
  }

  /**
   * Approves a user device IP address for login access.
   */
  async approveDevice(username: string, ipAddress: string): Promise<{ message: string }> {
    const user = await this.loginRepo.findUserByUsername(username);
    if (!user) {
      throw AppError.notFound('User not found', ErrorCode.NOT_FOUND);
    }

    await this.loginRepo.approveDevice(user.id, ipAddress);
    return { message: 'Device approved successfully' };
  }
}
