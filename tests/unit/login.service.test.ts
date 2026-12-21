import bcrypt from 'bcrypt';
import { encryptLoginPayload } from '../../src/common/crypto/payload-crypto';
import { ErrorCode } from '../../src/common/errors/error-codes';
import { SystemMailer } from '../../src/common/mailer/mailer';
import { sha256 } from '../../src/common/utils/token';
import { CustomInfoCode, Role } from '../../src/config/constants';
import { env } from '../../src/config/env';
import { UserDeviceRecord, UserRecord } from '../../src/modules/auth/auth.types';
import { ILoginRepository } from '../../src/modules/auth/login.repository';
import { LoginChallengeError, LoginService } from '../../src/modules/auth/login.service';
import { TokenService } from '../../src/modules/auth/token.service';

describe('LoginService', () => {
  let loginRepo: jest.Mocked<ILoginRepository>;
  let mailer: jest.Mocked<SystemMailer>;
  let tokenService: TokenService;
  let service: LoginService;
  let passwordHash: string;

  const approvedDevice: UserDeviceRecord = {
    id: 'dev-1',
    userId: 'user-1',
    ipAddress: '127.0.0.1',
    userAgent: 'jest',
    isApproved: true,
    lastUsedAt: new Date(),
    createdAt: new Date(),
  };

  let baseUser: UserRecord;

  beforeAll(async () => {
    passwordHash = await bcrypt.hash('StrongPassword1!', 4);
  });

  beforeEach(() => {
    baseUser = {
      id: 'user-1',
      username: 'john.doe',
      email: 'john@example.com',
      mobile: '9876543210',
      firstName: 'John',
      middleName: null,
      lastName: 'Doe',
      passwordHash,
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
    };

    loginRepo = {
      findUserByUsername: jest.fn(),
      findUserById: jest.fn(),
      updateLoginFailure: jest.fn(),
      resetLoginFailures: jest.fn(),
      saveLoginOtp: jest.fn(),
      incrementLoginOtpAttempts: jest.fn(),
      clearLoginOtp: jest.fn(),
      findDevice: jest.fn(),
      upsertDevice: jest.fn(),
      approveDevice: jest.fn(),
      touchDevice: jest.fn(),
      createRefreshToken: jest.fn(),
      findRefreshTokenByHash: jest.fn(),
      revokeRefreshToken: jest.fn(),
      revokeTokenFamily: jest.fn(),
    };

    mailer = {
      sendRegistrationLink: jest.fn().mockResolvedValue(undefined),
      sendRegistrationOtp: jest.fn().mockResolvedValue(undefined),
      sendLoginOtp: jest.fn().mockResolvedValue(undefined),
    };

    tokenService = new TokenService();
    service = new LoginService(loginRepo, tokenService, mailer);
  });

  function makeEncryptedLogin(overrides?: Partial<{ username: string; password: string; ipAddress: string }>) {
    return encryptLoginPayload(
      {
        username: overrides?.username ?? 'john.doe',
        password: overrides?.password ?? 'StrongPassword1!',
        ipAddress: overrides?.ipAddress ?? '127.0.0.1',
      },
      env.LOGIN_PASSPHRASE,
    );
  }

  it('logs in successfully when credentials, device, and status are valid', async () => {
    loginRepo.findUserByUsername.mockResolvedValue(baseUser);
    loginRepo.findDevice.mockResolvedValue(approvedDevice);
    loginRepo.createRefreshToken.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      tokenHash: 'hash',
      familyId: 'fam-1',
      expiresAt: new Date(Date.now() + 10000),
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    });

    const result = await service.login(makeEncryptedLogin());

    expect(result.id).toBe('user-1');
    expect(result.username).toBe('john.doe');
    expect(result.roles).toEqual([Role.USER]);
    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toBeTruthy();
    expect(loginRepo.createRefreshToken).toHaveBeenCalledTimes(1);
  });

  it('auto-approves a new IP/device and logs in successfully', async () => {
    loginRepo.findUserByUsername.mockResolvedValue(baseUser);
    loginRepo.findDevice.mockResolvedValue(null);
    loginRepo.createRefreshToken.mockResolvedValue({
      id: 'rt-2',
      userId: 'user-1',
      tokenHash: 'hash',
      familyId: 'fam-2',
      expiresAt: new Date(Date.now() + 10000),
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    });

    const result = await service.login(makeEncryptedLogin({ ipAddress: '10.0.0.5' }));

    expect(result.id).toBe('user-1');
    expect(result.accessToken).toBeTruthy();
    expect(loginRepo.upsertDevice).toHaveBeenCalledWith('user-1', '10.0.0.5', null, true);
  });

  it('throws 002 LOGIN_OTP_REQUIRED when requireOtp is true and no OTP provided', async () => {
    loginRepo.findUserByUsername.mockResolvedValue({
      ...baseUser,
      requireOtp: true,
    });
    loginRepo.findDevice.mockResolvedValue(approvedDevice);

    try {
      await service.login(makeEncryptedLogin());
      fail('Expected LoginChallengeError');
    } catch (err) {
      expect(err).toBeInstanceOf(LoginChallengeError);
      expect((err as LoginChallengeError).customInfo).toBe(CustomInfoCode.OTP_REQUIRED);
      expect(mailer.sendLoginOtp).toHaveBeenCalledTimes(1);
    }
  });

  it('throws 003 LOGIN_OTP_REQUIRED when user is not verified', async () => {
    loginRepo.findUserByUsername.mockResolvedValue({
      ...baseUser,
      isVerified: false,
    });
    loginRepo.findDevice.mockResolvedValue(approvedDevice);

    try {
      await service.login(makeEncryptedLogin());
      fail('Expected LoginChallengeError');
    } catch (err) {
      expect(err).toBeInstanceOf(LoginChallengeError);
      expect((err as LoginChallengeError).customInfo).toBe(CustomInfoCode.ACCOUNT_UNVERIFIED_OTP);
    }
  });

  it('completes login when valid OTP is provided for 002 challenge', async () => {
    loginRepo.findUserByUsername.mockResolvedValue({
      ...baseUser,
      requireOtp: true,
      loginOtpHash: sha256('654321'),
      loginOtpExpiresAt: new Date(Date.now() + 60000),
    });
    loginRepo.findDevice.mockResolvedValue(approvedDevice);
    loginRepo.createRefreshToken.mockResolvedValue({
      id: 'rt-1',
      userId: 'user-1',
      tokenHash: 'hash',
      familyId: 'fam-1',
      expiresAt: new Date(Date.now() + 10000),
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    });

    const result = await service.login(makeEncryptedLogin(), '654321');
    expect(result.accessToken).toBeTruthy();
    expect(loginRepo.clearLoginOtp).toHaveBeenCalledWith('user-1');
  });

  it('throws 403 ACCOUNT_EXPIRED when account is expired', async () => {
    loginRepo.findUserByUsername.mockResolvedValue({
      ...baseUser,
      expiresAt: new Date(Date.now() - 1000),
    });

    try {
      await service.login(makeEncryptedLogin());
      fail('Expected LoginChallengeError');
    } catch (err) {
      expect(err).toBeInstanceOf(LoginChallengeError);
      expect((err as LoginChallengeError).customInfo).toBe(CustomInfoCode.ACCOUNT_EXPIRED);
      expect((err as LoginChallengeError).code).toBe(ErrorCode.ACCOUNT_EXPIRED);
    }
  });

  it('locks account on 5th failed password attempt', async () => {
    loginRepo.findUserByUsername.mockResolvedValue({
      ...baseUser,
      failedLoginAttempts: 4,
    });

    await expect(
      service.login(makeEncryptedLogin({ password: 'WrongPassword1!' })),
    ).rejects.toMatchObject({
      code: ErrorCode.INVALID_CREDENTIALS,
    });

    expect(loginRepo.updateLoginFailure).toHaveBeenCalledWith(
      'user-1',
      5,
      expect.any(Date),
    );
  });

  it('detects refresh token reuse and revokes token family', async () => {
    const { token } = tokenService.signRefreshToken('user-1', 'fam-1');
    loginRepo.findRefreshTokenByHash.mockResolvedValue({
      id: 'rt-old',
      userId: 'user-1',
      tokenHash: sha256(token),
      familyId: 'fam-1',
      expiresAt: new Date(Date.now() + 60000),
      revokedAt: new Date(),
      replacedByTokenId: 'rt-new',
      createdAt: new Date(),
    });

    await expect(service.refresh(token)).rejects.toMatchObject({
      code: ErrorCode.TOKEN_REUSE_DETECTED,
    });
    expect(loginRepo.revokeTokenFamily).toHaveBeenCalledWith('fam-1');
  });
});
