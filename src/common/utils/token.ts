import crypto from 'crypto';

/**
 * Computes a hex-encoded SHA-256 hash of the given input.
 */
export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Generates a cryptographically secure random hex token.
 * @param byteLength Number of random bytes (default 32 -> 64 hex chars).
 */
export function randomToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('hex');
}

/**
 * Generates a 6-digit numeric OTP using crypto.randomInt.
 */
export function randomOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/**
 * Performs a constant-time string comparison to prevent timing attacks.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
