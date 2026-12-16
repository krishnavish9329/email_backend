import crypto from 'crypto';
import { AppError } from '../errors/app-error';
import { ErrorCode } from '../errors/error-codes';

export interface LoginPayload {
  username: string;
  password: string;
  ipAddress: string;
}

const SALT_BYTES = 16;
const IV_BYTES = 16;
const SALT_HEX_LEN = SALT_BYTES * 2; // 32 chars
const IV_HEX_LEN = IV_BYTES * 2; // 32 chars
const PBKDF2_ITERATIONS = 1000;
const KEY_LENGTH = 32; // 256 bits for AES-256
const PBKDF2_DIGEST = 'sha1';
const CIPHER_ALGORITHM = 'aes-256-cbc';

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.pbkdf2Sync(passphrase, salt, PBKDF2_ITERATIONS, KEY_LENGTH, PBKDF2_DIGEST);
}

/**
 * Encrypts a login payload in a format byte-compatible with CryptoJS:
 * salt_hex (32 chars) + iv_hex (32 chars) + base64_ciphertext
 * using PBKDF2(passphrase, salt, 1000, 32 bytes, SHA1) + AES-256-CBC (PKCS7).
 */
export function encryptLoginPayload(payload: LoginPayload, passphrase: string): string {
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const key = deriveKey(passphrase, salt);

  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, key, iv);
  const plaintext = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  return `${salt.toString('hex')}${iv.toString('hex')}${encrypted.toString('base64')}`;
}

/**
 * Decrypts a CryptoJS-compatible loginRequest string into { username, password, ipAddress }.
 */
export function decryptLoginPayload(encryptedPayload: string, passphrase: string): LoginPayload {
  const minLength = SALT_HEX_LEN + IV_HEX_LEN + 4;
  if (!encryptedPayload || encryptedPayload.length < minLength) {
    throw AppError.badRequest('Invalid encrypted login payload', ErrorCode.INVALID_LOGIN_PAYLOAD);
  }

  const saltHex = encryptedPayload.slice(0, SALT_HEX_LEN);
  const ivHex = encryptedPayload.slice(SALT_HEX_LEN, SALT_HEX_LEN + IV_HEX_LEN);
  const ciphertextBase64 = encryptedPayload.slice(SALT_HEX_LEN + IV_HEX_LEN);

  if (!/^[0-9a-fA-F]{32}$/.test(saltHex) || !/^[0-9a-fA-F]{32}$/.test(ivHex)) {
    throw AppError.badRequest('Malformed encrypted login payload', ErrorCode.INVALID_LOGIN_PAYLOAD);
  }

  try {
    const salt = Buffer.from(saltHex, 'hex');
    const iv = Buffer.from(ivHex, 'hex');
    const ciphertext = Buffer.from(ciphertextBase64, 'base64');
    const key = deriveKey(passphrase, salt);

    const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, key, iv);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed: unknown = JSON.parse(decrypted.toString('utf8'));

    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as Record<string, unknown>).username !== 'string' ||
      typeof (parsed as Record<string, unknown>).password !== 'string' ||
      typeof (parsed as Record<string, unknown>).ipAddress !== 'string'
    ) {
      throw AppError.badRequest('Invalid decrypted login payload structure', ErrorCode.INVALID_LOGIN_PAYLOAD);
    }

    const result = parsed as LoginPayload;
    if (!result.username.trim() || !result.password || !result.ipAddress.trim()) {
      throw AppError.badRequest('Missing required fields in login payload', ErrorCode.INVALID_LOGIN_PAYLOAD);
    }

    return {
      username: result.username.trim(),
      password: result.password,
      ipAddress: result.ipAddress.trim(),
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw AppError.badRequest('Failed to decrypt login payload', ErrorCode.INVALID_LOGIN_PAYLOAD);
  }
}
