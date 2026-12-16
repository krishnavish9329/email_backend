import crypto from 'crypto';
import {
  decryptSecret,
  encryptSecret,
  SecretCryptoConfig,
} from '../../src/common/crypto/secret-crypto';

function makeKey(): string {
  return crypto.randomBytes(32).toString('base64');
}

describe('secret-crypto', () => {
  const keyV1 = makeKey();
  const keyV2 = makeKey();
  const wrongKey = makeKey();

  const configV1: SecretCryptoConfig = {
    keys: { v1: keyV1 },
    currentVersion: 'v1',
  };

  it('encrypts and decrypts a secret in a round trip with matching AAD', () => {
    const plain = 'abcd-efgh-ijkl-mnop';
    const aad = 'mailbox-uuid-1234';

    const encrypted = encryptSecret(plain, aad, configV1);
    expect(encrypted.cipher).not.toBe(plain);
    expect(encrypted.keyVersion).toBe('v1');
    expect(Buffer.from(encrypted.iv, 'base64')).toHaveLength(12);
    expect(Buffer.from(encrypted.authTag, 'base64')).toHaveLength(16);

    const decrypted = decryptSecret(encrypted, aad, configV1);
    expect(decrypted).toBe(plain);
  });

  it('generates a unique random 12-byte IV for every encryption', () => {
    const plain = 'same-app-password';
    const aad = 'mailbox-uuid-1234';

    const first = encryptSecret(plain, aad, configV1);
    const second = encryptSecret(plain, aad, configV1);

    expect(first.iv).not.toBe(second.iv);
    expect(first.cipher).not.toBe(second.cipher);
  });

  it('fails to decrypt with the wrong key', () => {
    const aad = 'mailbox-uuid-1234';
    const encrypted = encryptSecret('secret-value', aad, configV1);

    const wrongConfig: SecretCryptoConfig = {
      keys: { v1: wrongKey },
      currentVersion: 'v1',
    };

    expect(() => decryptSecret(encrypted, aad, wrongConfig)).toThrow('Failed to decrypt secret');
  });

  it('fails to decrypt when the auth tag is tampered with', () => {
    const aad = 'mailbox-uuid-1234';
    const encrypted = encryptSecret('secret-value', aad, configV1);

    const tagBuf = Buffer.from(encrypted.authTag, 'base64');
    tagBuf[0] ^= 0xff;

    const tampered = {
      ...encrypted,
      authTag: tagBuf.toString('base64'),
    };

    expect(() => decryptSecret(tampered, aad, configV1)).toThrow('Failed to decrypt secret');
  });

  it('fails to decrypt when AAD does not match (cross-mailbox swap protection)', () => {
    const encrypted = encryptSecret('secret-value', 'mailbox-A', configV1);

    expect(() => decryptSecret(encrypted, 'mailbox-B', configV1)).toThrow(
      'Failed to decrypt secret',
    );
  });

  it('supports key rotation: decrypts v1 secrets after currentVersion rotates to v2', () => {
    const aad = 'mailbox-uuid-rotate';
    const oldSecret = encryptSecret('old-app-pass', aad, configV1);
    expect(oldSecret.keyVersion).toBe('v1');

    const rotatedConfig: SecretCryptoConfig = {
      keys: { v1: keyV1, v2: keyV2 },
      currentVersion: 'v2',
    };

    // Old record encrypted with v1 still decrypts using stored keyVersion
    expect(decryptSecret(oldSecret, aad, rotatedConfig)).toBe('old-app-pass');

    // New record encrypts with v2
    const newSecret = encryptSecret('new-app-pass', aad, rotatedConfig);
    expect(newSecret.keyVersion).toBe('v2');
    expect(decryptSecret(newSecret, aad, rotatedConfig)).toBe('new-app-pass');
  });
});
