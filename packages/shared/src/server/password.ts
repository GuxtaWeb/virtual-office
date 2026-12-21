import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/** Parâmetros OWASP para argon2id (19 MiB, 2 passadas, paralelismo 1). */
const MEMORY_KIB = 19_456;
const PASSES = 2;
const PARALLELISM = 1;
const TAG_LENGTH = 32;
const SALT_LENGTH = 16;

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '');

function derive(
  password: string,
  salt: Buffer,
  memory: number,
  passes: number,
  parallelism: number,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      { message: password, nonce: salt, memory, passes, parallelism, tagLength },
      (err, derived) => (err ? reject(err) : resolve(derived)),
    );
  });
}

/** Gera um hash PHC: `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const hash = await derive(password, salt, MEMORY_KIB, PASSES, PARALLELISM, TAG_LENGTH);
  return `$argon2id$v=19$m=${MEMORY_KIB},t=${PASSES},p=${PARALLELISM}$${b64(salt)}$${b64(hash)}`;
}

/** Confere a senha em tempo constante. Hash malformado → `false`. */
export async function verifyPassword(stored: string, password: string): Promise<boolean> {
  const match = PHC.exec(stored);
  if (!match) return false;
  const memory = Number(match[1]);
  const passes = Number(match[2]);
  const parallelism = Number(match[3]);
  // Limites defensivos contra hashes adulterados que travariam o servidor.
  if (
    memory < 8 ||
    memory > 1 << 20 ||
    passes < 1 ||
    passes > 10 ||
    parallelism < 1 ||
    parallelism > 16
  ) {
    return false;
  }
  const salt = Buffer.from(match[4]!, 'base64');
  const expected = Buffer.from(match[5]!, 'base64');
  if (salt.length < 8 || expected.length < 16) return false;
  try {
    const actual = await derive(password, salt, memory, passes, parallelism, expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
