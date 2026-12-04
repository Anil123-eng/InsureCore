import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { sha256Hex } from './crypto.js';

/**
 * bcrypt truncates input at 72 bytes. We pre-hash with SHA-256 so long
 * passphrases keep their full entropy, then bcrypt the 44-char base64 digest.
 */
function prehash(password: string): string {
  return sha256Hex(password);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(prehash(password), config.bcryptRounds);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(prehash(password), hash);
  } catch {
    return false;
  }
}
