import { decryptLoginPayload, encryptLoginPayload } from '../../src/common/crypto/payload-crypto';
import { AppError } from '../../src/common/errors/app-error';
import { ErrorCode } from '../../src/common/errors/error-codes';

describe('payload-crypto', () => {
  const passphrase = 'login_key_smpp_key';
  const samplePayload = {
    username: 'john.doe',
    password: 'StrongPassword1!',
    ipAddress: '192.168.1.10',
  };

  it('encrypts and decrypts payload in a round trip', () => {
    const encrypted = encryptLoginPayload(samplePayload, passphrase);
    expect(encrypted.length).toBeGreaterThan(64);

    const decrypted = decryptLoginPayload(encrypted, passphrase);
    expect(decrypted).toEqual(samplePayload);
  });

  it('produces unique ciphertexts for identical payloads due to random salt and IV', () => {
    const encrypted1 = encryptLoginPayload(samplePayload, passphrase);
    const encrypted2 = encryptLoginPayload(samplePayload, passphrase);
    expect(encrypted1).not.toBe(encrypted2);
  });

  it('fails to decrypt with the wrong passphrase', () => {
    const encrypted = encryptLoginPayload(samplePayload, passphrase);
    expect(() => decryptLoginPayload(encrypted, 'wrong_passphrase')).toThrow(AppError);
    try {
      decryptLoginPayload(encrypted, 'wrong_passphrase');
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(ErrorCode.INVALID_LOGIN_PAYLOAD);
    }
  });

  it('fails to decrypt tampered ciphertext', () => {
    const encrypted = encryptLoginPayload(samplePayload, passphrase);
    const tampered =
      encrypted.slice(0, -4) + (encrypted.endsWith('AAAA') ? 'BBBB' : 'AAAA');

    expect(() => decryptLoginPayload(tampered, passphrase)).toThrow(AppError);
  });

  it('rejects malformed or too-short payloads', () => {
    expect(() => decryptLoginPayload('', passphrase)).toThrow(AppError);
    expect(() => decryptLoginPayload('short', passphrase)).toThrow(AppError);
    expect(() => decryptLoginPayload('z'.repeat(80), passphrase)).toThrow(AppError);
  });
});
