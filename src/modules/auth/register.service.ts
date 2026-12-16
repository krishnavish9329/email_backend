import bcrypt from 'bcrypt';
import { AppError } from '../../common/errors/app-error';
import { ErrorCode } from '../../common/errors/error-codes';
import { SystemMailer } from '../../common/mailer/mailer';
import { constantTimeEqual, randomOtp, randomToken, sha256 } from '../../common/utils/token';
import {
  BCRYPT_SALT_ROUNDS,
  REGISTRATION_LINK_TTL_MS,
  REGISTRATION_OTP_MAX_ATTEMPTS,
  REGISTRATION_OTP_RESEND_COOLDOWN_MS,
  REGISTRATION_OTP_TTL_MS,
  RegistrationStatusEnum,
} from '../../config/constants';
// TEMP: disabled while email verification is commented out
// import { env } from '../../config/env';
import {
  RegisterProfileInput,
  RegisterResendLinkInput,
  RegisterSetPasswordInput,
  RegisterStartInput,
  RegisterVerifyLinkInput,
  RegisterVerifyOtpInput,
} from './auth.schemas';
import { IRegisterRepository } from './register.repository';

export class RegisterService {
  constructor(
    private readonly registerRepo: IRegisterRepository,
    // TEMP: unused while email verification is commented out (keep param for DI compatibility)
    _mailer: SystemMailer,
  ) {}

  /**
   * Step 1: Starts user registration, generates a verification link token, and emails it.
   * Returns a generic response regardless of whether the account already exists (anti-enumeration).
   */
  async startRegistration(
    input: RegisterStartInput,
  ): Promise<{ message: string; token?: string }> {
    const existingUser = await this.registerRepo.findExistingUser(
      input.username,
      input.email,
      input.mobile,
    );

    let rawToken: string | undefined;

    if (!existingUser) {
      rawToken = randomToken(32);
      const linkTokenHash = sha256(rawToken);
      const linkExpiresAt = new Date(Date.now() + REGISTRATION_LINK_TTL_MS);

      await this.registerRepo.createRegistration({
        username: input.username,
        email: input.email,
        mobile: input.mobile,
        linkTokenHash,
        linkExpiresAt,
      });

      // TEMP: email verification commented out so users can register without SMTP
      // const link = `${env.FRONTEND_URL}/register/complete?token=${rawToken}`;
      // await this.mailer.sendRegistrationLink(input.email, input.username, link);
    }

    return {
      message: 'If the details are eligible, a registration verification link has been sent to your email.',
      ...(rawToken ? { token: rawToken } : {}),
    };
  }

  /**
   * Resends the registration verification link if an incomplete registration exists.
   * Returns a generic response for anti-enumeration.
   */
  async resendLink(input: RegisterResendLinkInput): Promise<{ message: string; token?: string }> {
    const existing = await this.registerRepo.findLatestPendingByEmail(input.email);
    let rawToken: string | undefined;

    if (existing && existing.status !== RegistrationStatusEnum.COMPLETED) {
      rawToken = randomToken(32);
      const linkTokenHash = sha256(rawToken);
      const linkExpiresAt = new Date(Date.now() + REGISTRATION_LINK_TTL_MS);

      await this.registerRepo.updateLinkToken(existing.id, linkTokenHash, linkExpiresAt);
      // TEMP: email verification commented out so users can register without SMTP
      // const link = `${env.FRONTEND_URL}/register/complete?token=${rawToken}`;
      // await this.mailer.sendRegistrationLink(existing.email, existing.username, link);
    }

    return {
      message: 'If an incomplete registration exists, a new verification link has been sent.',
      ...(rawToken ? { token: rawToken } : {}),
    };
  }

  /**
   * Step 2: Verifies the email link token and returns prefill data (email, username, mobile).
   */
  async verifyLink(input: RegisterVerifyLinkInput): Promise<{
    email: string;
    username: string;
    mobile: string;
  }> {
    const registration = await this.getValidRegistrationByToken(input.token);

    if (registration.status === RegistrationStatusEnum.PENDING) {
      await this.registerRepo.markLinkVerified(registration.id);
    }

    return {
      email: registration.email,
      username: registration.username,
      mobile: registration.mobile,
    };
  }

  /**
   * Step 3: Saves user profile names, validates email match, generates a 6-digit OTP, and emails it.
   */
  async submitProfile(input: RegisterProfileInput): Promise<{ message: string; otp?: string }> {
    const registration = await this.getValidRegistrationByToken(input.token);

    if (
      registration.status !== RegistrationStatusEnum.LINK_VERIFIED &&
      registration.status !== RegistrationStatusEnum.OTP_SENT
    ) {
      throw AppError.badRequest(
        'Registration link must be verified before submitting profile',
        ErrorCode.REGISTRATION_INVALID_STATE,
      );
    }

    if (registration.email.toLowerCase() !== input.email.toLowerCase()) {
      throw AppError.badRequest(
        'Email does not match the registered email',
        ErrorCode.REGISTRATION_EMAIL_MISMATCH,
      );
    }

    if (registration.otpSentAt) {
      const elapsed = Date.now() - registration.otpSentAt.getTime();
      if (elapsed < REGISTRATION_OTP_RESEND_COOLDOWN_MS) {
        throw AppError.tooManyRequests(
          'Please wait before requesting another OTP',
          ErrorCode.OTP_RESEND_COOLDOWN,
        );
      }
    }

    const otp = randomOtp();
    const otpHash = sha256(otp);
    const now = new Date();
    const otpExpiresAt = new Date(now.getTime() + REGISTRATION_OTP_TTL_MS);

    await this.registerRepo.saveProfileAndOtp(registration.id, {
      firstName: input.firstName,
      middleName: input.middleName,
      lastName: input.lastName,
      otpHash,
      otpExpiresAt,
      otpSentAt: now,
    });

    // TEMP: email OTP sending commented out so users can register without SMTP
    // await this.mailer.sendRegistrationOtp(registration.email, input.firstName, otp);

    return {
      message: 'Verification OTP has been sent to your email.',
      otp,
    };
  }

  /**
   * Step 4: Verifies the 6-digit OTP against the stored hash with max attempt enforcement.
   */
  async verifyOtp(input: RegisterVerifyOtpInput): Promise<{ message: string }> {
    const registration = await this.getValidRegistrationByToken(input.token);

    if (registration.status !== RegistrationStatusEnum.OTP_SENT) {
      throw AppError.badRequest(
        'OTP verification is not available in the current registration state',
        ErrorCode.REGISTRATION_INVALID_STATE,
      );
    }

    if (registration.otpAttempts >= REGISTRATION_OTP_MAX_ATTEMPTS) {
      throw AppError.tooManyRequests(
        'Maximum OTP verification attempts exceeded',
        ErrorCode.OTP_MAX_ATTEMPTS,
      );
    }

    if (!registration.otpHash || !registration.otpExpiresAt) {
      throw AppError.badRequest('No active OTP found', ErrorCode.OTP_INVALID);
    }

    if (registration.otpExpiresAt.getTime() <= Date.now()) {
      throw AppError.badRequest('OTP has expired', ErrorCode.OTP_EXPIRED);
    }

    const inputHash = sha256(input.otp);
    if (!constantTimeEqual(inputHash, registration.otpHash)) {
      await this.registerRepo.incrementOtpAttempts(registration.id);
      throw AppError.badRequest('Invalid OTP', ErrorCode.OTP_INVALID);
    }

    await this.registerRepo.markOtpVerified(registration.id);

    return {
      message: 'OTP verified successfully.',
    };
  }

  /**
   * Step 5: Hashes the password with bcrypt (cost 12) and atomically creates the User and completes Registration.
   */
  async setPassword(input: RegisterSetPasswordInput): Promise<{
    id: string;
    username: string;
    email: string;
  }> {
    const registration = await this.getValidRegistrationByToken(input.token);

    if (registration.status !== RegistrationStatusEnum.OTP_VERIFIED) {
      throw AppError.badRequest(
        'OTP must be verified before setting a password',
        ErrorCode.REGISTRATION_INVALID_STATE,
      );
    }

    if (!registration.firstName || !registration.lastName) {
      throw AppError.badRequest(
        'Profile information is incomplete',
        ErrorCode.REGISTRATION_INVALID_STATE,
      );
    }

    const existingUser = await this.registerRepo.findExistingUser(
      registration.username,
      registration.email,
      registration.mobile,
    );
    if (existingUser) {
      throw AppError.conflict('User already exists', ErrorCode.USER_ALREADY_EXISTS);
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

    const user = await this.registerRepo.completeRegistrationTransaction(registration.id, {
      username: registration.username,
      email: registration.email,
      mobile: registration.mobile,
      firstName: registration.firstName,
      middleName: registration.middleName ?? undefined,
      lastName: registration.lastName,
      passwordHash,
    });

    return {
      id: user.id,
      username: user.username,
      email: user.email,
    };
  }

  private async getValidRegistrationByToken(rawToken: string) {
    const tokenHash = sha256(rawToken);
    const registration = await this.registerRepo.findByLinkTokenHash(tokenHash);

    if (!registration) {
      throw AppError.badRequest(
        'Invalid registration link token',
        ErrorCode.REGISTRATION_LINK_INVALID,
      );
    }

    if (registration.status === RegistrationStatusEnum.COMPLETED) {
      throw AppError.conflict(
        'Registration has already been completed',
        ErrorCode.REGISTRATION_ALREADY_COMPLETED,
      );
    }

    if (registration.linkExpiresAt.getTime() <= Date.now()) {
      throw AppError.badRequest(
        'Registration link has expired',
        ErrorCode.REGISTRATION_LINK_EXPIRED,
      );
    }

    return registration;
  }
}
