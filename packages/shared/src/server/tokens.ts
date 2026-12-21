import { createHash, randomBytes } from 'node:crypto';

/** Token aleatório em base64url (32 bytes → 43 caracteres). */
export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 em base64url. Usado para guardar refresh tokens sem o valor original. */
export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('base64url');
}
