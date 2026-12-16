import crypto from 'crypto';
import { env } from '../../config/env';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

export interface EncryptedSecret {
  cipher: string;
  iv: string;
  authTag: string;
  keyVersion: string;
}

export interface SecretCryptoConfig {
  keys: Record<string, string>;
  currentVersion: string;
}

function getDefaultConfig(): SecretCryptoConfig {
  return {
    keys: env.MAILBOX_KEYS,
    currentVersion: env.MAILBOX_KEY_CURRENT,
  };
}

function resolveKeyBuffer(keys: Record<string, string>, version: string): Buffer {
  const encoded = keys[version];
  if (!encoded) {
    throw new Error(`Encryption key version "${version}" is not configured`);
  }

  const keyBuf = Buffer.from(encoded, 'base64');
  if (keyBuf.length !== KEY_LENGTH) {
    throw new Error(`Encryption key "${version}" must be ${KEY_LENGTH} bytes`);
  }

  return keyBuf;
}

/**
 * Encrypts a plaintext secret using AES-256-GCM with a random 12-byte IV
 * and Additional Authenticated Data (AAD, e.g., mailbox ID).
 */
export function encryptSecret(
  plain: string,
  aad: string,
  config: SecretCryptoConfig = getDefaultConfig(),
): EncryptedSecret {
  if (!plain) {
    throw new Error('Plaintext secret must not be empty');
  }
  if (!aad) {
    throw new Error('AAD must not be empty');
  }

  const keyVersion = config.currentVersion;
  const key = resolveKeyBuffer(config.keys, keyVersion);
  const iv = crypto.randomBytes(IV_LENGTH);

  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  cipher.setAAD(Buffer.from(aad, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    cipher: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    keyVersion,
  };
}

/**
 * Decrypts an AES-256-GCM encrypted secret using the stored keyVersion and AAD.
 * Supports key rotation by looking up the version stored with the ciphertext.
 */
export function decryptSecret(
  secret: EncryptedSecret,
  aad: string,
  config: SecretCryptoConfig = getDefaultConfig(),
): string {
  if (!aad) {
    throw new Error('AAD must not be empty');
  }

  const key = resolveKeyBuffer(config.keys, secret.keyVersion);
  const iv = Buffer.from(secret.iv, 'base64');
  const authTag = Buffer.from(secret.authTag, 'base64');
  const ciphertext = Buffer.from(secret.cipher, 'base64');

  if (iv.length !== IV_LENGTH) {
    throw new Error('Invalid IV length');
  }
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error('Invalid auth tag length');
  }

  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);

    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new Error('Failed to decrypt secret');
  }
}
