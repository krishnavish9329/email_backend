import { constantTimeEqual, randomOtp, randomToken, sha256 } from '../../src/common/utils/token';

describe('token utils', () => {
  it('computes deterministic SHA-256 hex digest', () => {
    const hash1 = sha256('hello');
    const hash2 = sha256('hello');
    const hash3 = sha256('world');

    expect(hash1).toHaveLength(64);
    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
  });

  it('generates random hex tokens of expected length', () => {
    const token1 = randomToken(32);
    const token2 = randomToken(32);

    expect(token1).toHaveLength(64);
    expect(token1).toMatch(/^[0-9a-f]{64}$/);
    expect(token1).not.toBe(token2);
  });

  it('generates 6-digit numeric OTPs', () => {
    for (let i = 0; i < 20; i += 1) {
      const otp = randomOtp();
      expect(otp).toMatch(/^\d{6}$/);
      const num = Number(otp);
      expect(num).toBeGreaterThanOrEqual(100000);
      expect(num).toBeLessThan(1000000);
    }
  });

  it('performs constant-time string comparison', () => {
    expect(constantTimeEqual('abc123', 'abc123')).toBe(true);
    expect(constantTimeEqual('abc123', 'abc124')).toBe(false);
    expect(constantTimeEqual('abc123', 'abc12')).toBe(false);
  });
});
