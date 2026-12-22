import { describe, expect, it } from 'vitest';
import { tokenExpiresAt } from './token-expiry';

function jwt(payload: object): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(payload)}.assinatura`;
}

describe('tokenExpiresAt', () => {
  it('lê o exp do payload do JWT, em ms', () => {
    expect(tokenExpiresAt(jwt({ sub: 'ana', exp: 1_900_000_000 }))).toBe(1_900_000_000_000);
  });

  it('payload com caracteres fora do ASCII (base64url com - e _)', () => {
    expect(tokenExpiresAt(jwt({ name: 'João ção ~~~ ???', exp: 2_000_000_000 }))).toBe(
      2_000_000_000_000,
    );
  });

  it('sem token, malformado ou sem exp → null', () => {
    expect(tokenExpiresAt(null)).toBeNull();
    expect(tokenExpiresAt('nao-e-jwt')).toBeNull();
    expect(tokenExpiresAt('a.%%%.c')).toBeNull();
    expect(tokenExpiresAt(jwt({ sub: 'ana' }))).toBeNull();
    expect(tokenExpiresAt(jwt({ exp: 'amanhã' }))).toBeNull();
  });
});
