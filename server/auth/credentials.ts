import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number, options: object) => Promise<Buffer>;
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 32, options);
  return salt.toString('hex') + ':' + key.toString('hex');
}

export async function verifyPassword(password: string, stored: string | null) {
  const [salt, hash] = (stored || '0'.repeat(32) + ':' + '0'.repeat(64)).split(':');
  const key = await derive(password, Buffer.from(salt, 'hex'), 32, options);
  return timingSafeEqual(key, Buffer.from(hash, 'hex')) && Boolean(stored);
}

export function newToken() {
  return randomBytes(32).toString('base64url');
}

export function digest(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
