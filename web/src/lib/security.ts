import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

export const MIN_STUDENT_PASSWORD_LENGTH = 4;
export const MAX_STUDENT_PASSWORD_LENGTH = 128;
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 60_000;

/**
 * Hashes a per-PC machine token using SHA-256 hex digest for DB lookup.
 */
export function hashMachineToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim(), 'utf8').digest('hex');
}

/**
 * Generates a cryptographically random machine token and its SHA-256 hash.
 */
export function generateMachineTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  return {
    rawToken,
    tokenHash: hashMachineToken(rawToken),
  };
}

/**
 * Hashes a student password with bcrypt (cost 10).
 */
export async function hashStudentPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

/**
 * Verifies a plaintext student password against its stored bcrypt hash.
 */
export async function verifyStudentPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Extracts a Bearer token from an Authorization header value.
 */
export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}
