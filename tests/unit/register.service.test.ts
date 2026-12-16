import { AppError } from '../../src/common/errors/app-error';
import { ErrorCode } from '../../src/common/errors/error-codes';
import { SystemMailer } from '../../src/common/mailer/mailer';
import { sha256 } from '../../src/common/utils/token';
import { RegistrationStatusEnum, Role } from '../../src/config/constants';
import { RegistrationRecord, UserRecord } from '../../src/modules/auth/auth.types';
import { IRegisterRepository } from '../../src/modules/auth/register.repository';
import { RegisterService } from '../../src/modules/auth/register.service';

describe('RegisterService', () => {
  let registerRepo: jest.Mocked<IRegisterRepository>;
  let mailer: jest.Mocked<SystemMailer>;
  let service: RegisterService;

  const baseRegistration: RegistrationRecord = {
    id: 'reg-1',
    username: 'john.doe',
    email: 'john@example.com',
    mobile: '9876543210',
    firstName: 'John',
    middleName: null,
    lastName: 'Doe',
    status: RegistrationStatusEnum.PENDING,
    linkTokenHash: sha256('raw-token'),
    linkExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
    otpHash: null,
    otpExpiresAt: null,
    otpAttempts: 0,
    otpSentAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(() => {
    registerRepo = {
      findExistingUser: jest.fn(),
      createRegistration: jest.fn(),
      findByLinkTokenHash: jest.fn(),
      findLatestPendingByEmail: jest.fn(),
      updateLinkToken: jest.fn(),
      markLinkVerified: jest.fn(),
      saveProfileAndOtp: jest.fn(),
      incrementOtpAttempts: jest.fn(),
      markOtpVerified: jest.fn(),
      completeRegistrationTransaction: jest.fn(),
    };

    mailer = {
      sendRegistrationLink: jest.fn().mockResolvedValue(undefined),
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendLoginOtp: jest.fn().mockResolvedValue(undefined),
    };

    service = new RegisterService(registerRepo, mailer);
  });

  describe('startRegistration', () => {
    it('creates registration and sends link when user does not exist', async () => {
      registerRepo.findExistingUser.mockResolvedValue(null);
      registerRepo.createRegistration.mockResolvedValue(baseRegistration);

      const res = await service.startRegistration({
        username: 'john.doe',
        email: 'john@example.com',
        mobile: '9876543210',
      });

      expect(res.message).toContain('registration verification link');
      expect(res.token).toBeTruthy();
      expect(registerRepo.createRegistration).toHaveBeenCalledTimes(1);
      // TEMP: mailer commented out while email verification is disabled
      // expect(mailer.sendRegistrationLink).toHaveBeenCalledTimes(1);
    });

    it('returns generic message without creating registration if user exists (anti-enumeration)', async () => {
      registerRepo.findExistingUser.mockResolvedValue({ id: 'u1' } as UserRecord);

      const res = await service.startRegistration({
        username: 'john.doe',
        email: 'john@example.com',
        mobile: '9876543210',
      });

      expect(res.message).toContain('registration verification link');
      expect(registerRepo.createRegistration).not.toHaveBeenCalled();
      expect(mailer.sendRegistrationLink).not.toHaveBeenCalled();
    });
  });

  describe('verifyLink', () => {
    it('marks PENDING registration as LINK_VERIFIED and returns prefill data', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue(baseRegistration);
      registerRepo.markLinkVerified.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.LINK_VERIFIED,
      });

      const res = await service.verifyLink({ token: 'raw-token' });
      expect(res).toEqual({
        email: 'john@example.com',
        username: 'john.doe',
        mobile: '9876543210',
      });
      expect(registerRepo.markLinkVerified).toHaveBeenCalledWith('reg-1');
    });

    it('rejects expired link', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        linkExpiresAt: new Date(Date.now() - 1000),
      });

      await expect(service.verifyLink({ token: 'raw-token' })).rejects.toMatchObject({
        code: ErrorCode.REGISTRATION_LINK_EXPIRED,
      });
    });
  });

  describe('submitProfile', () => {
    it('rejects mismatched email', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.LINK_VERIFIED,
      });

      await expect(
        service.submitProfile({
          token: 'raw-token',
          firstName: 'John',
          lastName: 'Doe',
          email: 'other@example.com',
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.REGISTRATION_EMAIL_MISMATCH,
      });
    });

    it('enforces 60s resend cooldown', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
        otpSentAt: new Date(Date.now() - 10 * 1000),
      });

      await expect(
        service.submitProfile({
          token: 'raw-token',
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.OTP_RESEND_COOLDOWN,
      });
    });

    it('saves profile and sends OTP on valid request', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.LINK_VERIFIED,
      });
      registerRepo.saveProfileAndOtp.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
      });

      const res = await service.submitProfile({
        token: 'raw-token',
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
      });

      expect(res.message).toContain('OTP');
      expect(res.otp).toMatch(/^\d{6}$/);
      expect(registerRepo.saveProfileAndOtp).toHaveBeenCalledTimes(1);
      // TEMP: mailer commented out while email verification is disabled
      // expect(mailer.sendRegistrationOtp).toHaveBeenCalledTimes(1);
    });
  });

  describe('verifyOtp', () => {
    it('verifies valid OTP and clears hash', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
        otpHash: sha256('123456'),
        otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      const res = await service.verifyOtp({ token: 'raw-token', otp: '123456' });
      expect(res.message).toContain('verified');
      expect(registerRepo.markOtpVerified).toHaveBeenCalledWith('reg-1');
    });

    it('increments attempts on wrong OTP', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
        otpHash: sha256('123456'),
        otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      await expect(service.verifyOtp({ token: 'raw-token', otp: '000000' })).rejects.toMatchObject({
        code: ErrorCode.OTP_INVALID,
      });
      expect(registerRepo.incrementOtpAttempts).toHaveBeenCalledWith('reg-1');
    });

    it('rejects when max attempts exceeded', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
        otpAttempts: 5,
        otpHash: sha256('123456'),
        otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      await expect(service.verifyOtp({ token: 'raw-token', otp: '123456' })).rejects.toMatchObject({
        code: ErrorCode.OTP_MAX_ATTEMPTS,
      });
    });

    it('rejects expired OTP', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
        otpHash: sha256('123456'),
        otpExpiresAt: new Date(Date.now() - 1000),
      });

      await expect(service.verifyOtp({ token: 'raw-token', otp: '123456' })).rejects.toMatchObject({
        code: ErrorCode.OTP_EXPIRED,
      });
    });
  });

  describe('setPassword', () => {
    it('hashes password and completes registration in transaction', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_VERIFIED,
      });
      registerRepo.findExistingUser.mockResolvedValue(null);
      registerRepo.completeRegistrationTransaction.mockResolvedValue({
        id: 'user-1',
        username: 'john.doe',
        email: 'john@example.com',
        mobile: '9876543210',
        firstName: 'John',
        middleName: null,
        lastName: 'Doe',
        passwordHash: 'hashed',
        roles: [Role.USER],
        isVerified: true,
        requireOtp: false,
        loginOtpHash: null,
        loginOtpExpiresAt: null,
        loginOtpAttempts: 0,
        failedLoginAttempts: 0,
        lockedUntil: null,
        expiresAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await service.setPassword({
        token: 'raw-token',
        password: 'StrongPassword1!',
        confirmPassword: 'StrongPassword1!',
      });

      expect(res).toEqual({
        id: 'user-1',
        username: 'john.doe',
        email: 'john@example.com',
      });
      expect(registerRepo.completeRegistrationTransaction).toHaveBeenCalledTimes(1);
    });

    it('rejects if OTP is not yet verified', async () => {
      registerRepo.findByLinkTokenHash.mockResolvedValue({
        ...baseRegistration,
        status: RegistrationStatusEnum.OTP_SENT,
      });

      await expect(
        service.setPassword({
          token: 'raw-token',
          password: 'StrongPassword1!',
          confirmPassword: 'StrongPassword1!',
        }),
      ).rejects.toBeInstanceOf(AppError);
    });
  });
});
