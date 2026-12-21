import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ACCESS_TOKEN_TTL_SEC } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigModule } from '../../config/config.module.js';
import { testEnv } from '../../testing/test-env.js';
import { AppException } from '../errors/app-exception.js';
import { AuthCoreModule } from './auth-core.module.js';
import { TokenService } from './token.service.js';

const user = { userId: 'user_ana', email: 'ana@demo.local' };
const T0 = Date.parse('2026-12-21T12:00:00.000Z');

async function createTokenService(jwtSecret?: string): Promise<TokenService> {
  const env = testEnv(jwtSecret ? { JWT_SECRET: jwtSecret } : {});
  const moduleRef = await Test.createTestingModule({
    imports: [ConfigModule.forRoot(env), AuthCoreModule],
  }).compile();
  return moduleRef.get(TokenService);
}

function expectUnauthorized(fn: () => unknown): void {
  let caught: unknown;
  try {
    fn();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppException);
  expect((caught as AppException).code).toBe('UNAUTHORIZED');
  expect((caught as AppException).getStatus()).toBe(401);
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('TokenService', () => {
  let tokens: TokenService;

  beforeEach(async () => {
    tokens = await createTokenService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('assinar e verificar devolve o mesmo AuthUser', () => {
    const token = tokens.signAccessToken(user);
    expect(tokens.verifyAccessToken(token)).toEqual(user);
  });

  it('assina com HS256, sub, email e validade de ACCESS_TOKEN_TTL_SEC', () => {
    const token = tokens.signAccessToken(user);
    const decoded = new JwtService().decode<{
      sub: string;
      email: string;
      iat: number;
      exp: number;
    }>(token, { complete: true });
    expect(decoded.header.alg).toBe('HS256');
    expect(decoded.payload).toMatchObject({ sub: user.userId, email: user.email });
    expect(decoded.payload.exp - decoded.payload.iat).toBe(ACCESS_TOKEN_TTL_SEC);
  });

  it('informa quando o token expira', () => {
    vi.useFakeTimers({ now: T0 });
    const token = tokens.signAccessToken(user);
    expect(tokens.verifyAccessTokenWithExpiry(token)).toEqual({
      user,
      expiresAt: T0 + ACCESS_TOKEN_TTL_SEC * 1000,
    });
  });

  it('token expirado (relógio falso +901 s) dá UNAUTHORIZED', () => {
    vi.useFakeTimers({ now: T0 });
    const token = tokens.signAccessToken(user);

    vi.setSystemTime(T0 + 899_000);
    expect(tokens.verifyAccessToken(token)).toEqual(user);

    vi.setSystemTime(T0 + 901_000);
    expectUnauthorized(() => tokens.verifyAccessToken(token));
  });

  it('token assinado com outro segredo dá UNAUTHORIZED', async () => {
    const other = await createTokenService('outro-segredo-com-mais-de-32-caracteres!');
    expectUnauthorized(() => tokens.verifyAccessToken(other.signAccessToken(user)));
  });

  it('token com outro algoritmo, mesmo com o segredo certo, dá UNAUTHORIZED', () => {
    const hs512 = new JwtService({ secret: testEnv().JWT_SECRET }).sign(
      { sub: user.userId, email: user.email },
      { algorithm: 'HS512', expiresIn: 60 },
    );
    expectUnauthorized(() => tokens.verifyAccessToken(hs512));
  });

  it('token sem assinatura (alg none) dá UNAUTHORIZED', () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: user.userId, email: user.email, exp })}.`;
    expectUnauthorized(() => tokens.verifyAccessToken(unsigned));
  });

  it('token malformado ou com payload incompleto dá UNAUTHORIZED', () => {
    expectUnauthorized(() => tokens.verifyAccessToken(''));
    expectUnauthorized(() => tokens.verifyAccessToken('isto-nao-e-um-jwt'));
    const withoutEmail = new JwtService({ secret: testEnv().JWT_SECRET }).sign(
      { sub: user.userId },
      { algorithm: 'HS256', expiresIn: 60 },
    );
    expectUnauthorized(() => tokens.verifyAccessToken(withoutEmail));
  });
});
