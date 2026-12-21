import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';
import { generateToken, sha256 } from './tokens.js';

describe('hashPassword / verifyPassword', () => {
  it('confere a senha correta e recusa a errada', async () => {
    const hash = await hashPassword('senha-secreta');
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(await verifyPassword(hash, 'senha-secreta')).toBe(true);
    expect(await verifyPassword(hash, 'senha-errada')).toBe(false);
  });

  it('gera hashes diferentes para a mesma senha (salt aleatório)', async () => {
    expect(await hashPassword('abc12345')).not.toBe(await hashPassword('abc12345'));
  });

  it('devolve false para hash malformado, sem lançar', async () => {
    expect(await verifyPassword('não-é-um-hash', 'x')).toBe(false);
    expect(await verifyPassword('$argon2id$v=19$m=1,t=1,p=1$$', 'x')).toBe(false);
  });
});

describe('tokens', () => {
  it('gera tokens base64url aleatórios', () => {
    const a = generateToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateToken()).not.toBe(a);
  });

  it('sha256 é estável', () => {
    expect(sha256('abc')).toBe(sha256('abc'));
    expect(sha256('abc')).not.toBe(sha256('abd'));
  });
});
