import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const validSource = {
  DATABASE_URL: 'postgresql://vo:vo@localhost:5432/virtual_office',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'dev-only-jwt-secret-change-me-0123456789',
  WEB_ORIGIN: 'http://localhost:3000',
  LIVEKIT_URL: 'ws://localhost:7880',
  LIVEKIT_API_KEY: 'devkey',
  LIVEKIT_API_SECRET: 'secret',
};

const REQUIRED_KEYS = Object.keys(validSource);

function errorMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return (error as Error).message;
  }
  throw new Error('era esperado um erro');
}

describe('loadEnv', () => {
  it('sem variáveis, falha e lista todas as obrigatórias (inclusive DATABASE_URL e JWT_SECRET)', () => {
    const message = errorMessage(() => loadEnv({}));
    expect(message).toContain('DATABASE_URL');
    expect(message).toContain('JWT_SECRET');
    for (const key of REQUIRED_KEYS) expect(message).toContain(key);
    // Variáveis com valor padrão não aparecem como faltando.
    expect(message).not.toContain('API_PORT');
    expect(message).not.toContain('NODE_ENV');
  });

  it('recusa JWT_SECRET fraco (10 caracteres) sem repetir o valor na mensagem', () => {
    const message = errorMessage(() => loadEnv({ ...validSource, JWT_SECRET: 'abcdefghij' }));
    expect(message).toContain('JWT_SECRET');
    expect(message).toContain('32');
    expect(message).not.toContain('abcdefghij');
  });

  it('com o ambiente completo, aplica os padrões (API_PORT 4000, NODE_ENV development)', () => {
    const env = loadEnv(validSource);
    expect(env.API_PORT).toBe(4000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.DATABASE_URL).toBe(validSource.DATABASE_URL);
  });

  it('converte API_PORT para número e recusa porta inválida', () => {
    expect(loadEnv({ ...validSource, API_PORT: '4100' }).API_PORT).toBe(4100);
    expect(errorMessage(() => loadEnv({ ...validSource, API_PORT: 'abc' }))).toContain('API_PORT');
    expect(errorMessage(() => loadEnv({ ...validSource, API_PORT: '70000' }))).toContain(
      'API_PORT',
    );
  });

  it('trata variável vazia como ausente', () => {
    const message = errorMessage(() => loadEnv({ ...validSource, DATABASE_URL: '', API_PORT: '' }));
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('API_PORT');
  });

  it('recusa URL com protocolo errado', () => {
    expect(
      errorMessage(() => loadEnv({ ...validSource, REDIS_URL: 'http://localhost:6379' })),
    ).toContain('REDIS_URL');
    expect(
      errorMessage(() => loadEnv({ ...validSource, DATABASE_URL: 'localhost:5432' })),
    ).toContain('DATABASE_URL');
    expect(
      errorMessage(() => loadEnv({ ...validSource, WEB_ORIGIN: 'javascript:alert(1)' })),
    ).toContain('WEB_ORIGIN');
  });

  it('recusa NODE_ENV desconhecido', () => {
    expect(errorMessage(() => loadEnv({ ...validSource, NODE_ENV: 'staging' }))).toContain(
      'NODE_ENV',
    );
  });

  it('normaliza WEB_ORIGIN para a origem, que é o que o CORS compara', () => {
    expect(loadEnv({ ...validSource, WEB_ORIGIN: 'http://localhost:3000/' }).WEB_ORIGIN).toBe(
      'http://localhost:3000',
    );
  });

  it('devolve um objeto imutável e ignora variáveis desconhecidas', () => {
    const env = loadEnv({ ...validSource, PATH: '/usr/bin' });
    expect(Object.isFrozen(env)).toBe(true);
    expect(env).not.toHaveProperty('PATH');
  });

  it('LIVEKIT_ROOM_PREFIX separa ambientes que dividem um servidor LiveKit; sem ela, nada', () => {
    expect(loadEnv(validSource).LIVEKIT_ROOM_PREFIX).toBe('');
    expect(loadEnv({ ...validSource, LIVEKIT_ROOM_PREFIX: 'e2e:' }).LIVEKIT_ROOM_PREFIX).toBe(
      'e2e:',
    );
    expect(() => loadEnv({ ...validSource, LIVEKIT_ROOM_PREFIX: 'e2e' })).toThrow(
      /LIVEKIT_ROOM_PREFIX/,
    );
  });

  it('LIVEKIT_INTERNAL_URL é por onde a API fala com o LiveKit; sem ela, o endereço público', () => {
    expect(loadEnv(validSource).LIVEKIT_INTERNAL_URL).toBe('ws://localhost:7880');
    const env = loadEnv({
      ...validSource,
      LIVEKIT_URL: 'wss://escritorio.exemplo',
      LIVEKIT_INTERNAL_URL: 'http://livekit:7880',
    });
    expect(env.LIVEKIT_URL).toBe('wss://escritorio.exemplo');
    expect(env.LIVEKIT_INTERNAL_URL).toBe('http://livekit:7880');
  });

  it('TRUST_PROXY é quantos proxies há na frente da API; sem ela, nenhum', () => {
    expect(loadEnv(validSource).TRUST_PROXY).toBe(0);
    expect(loadEnv({ ...validSource, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    for (const TRUST_PROXY of ['true', '-1', '1.5']) {
      expect(errorMessage(() => loadEnv({ ...validSource, TRUST_PROXY }))).toContain('TRUST_PROXY');
    }
  });
});

describe('loadEnv em produção', () => {
  const production = {
    ...validSource,
    NODE_ENV: 'production',
    JWT_SECRET: 'uGk3v0Y1m8Qd5Zr7Tn2Xc9Lb4Wf6Hs0P',
    WEB_ORIGIN: 'https://escritorio.exemplo',
    LIVEKIT_URL: 'wss://escritorio.exemplo',
    LIVEKIT_API_KEY: 'APIw3Rk9',
    LIVEKIT_API_SECRET: 'q8Vn1Zt6Bx3Md7Lc0Jh5Rs2Yf4Kp9GwE',
  };

  it('aceita um ambiente próprio', () => {
    expect(loadEnv(production).NODE_ENV).toBe('production');
  });

  it.each(['JWT_SECRET', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'])(
    'recusa %s do .env.example, que está publicada no repositório',
    (key) => {
      const example = parseEnv(
        readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'),
      );
      const message = errorMessage(() => loadEnv({ ...production, [key]: example[key] }));
      expect(message).toContain(`- ${key}: `);
      expect(message).toContain('desenvolvimento');
      expect(message).not.toContain(example[key]);
      // Em desenvolvimento, ela serve.
      expect(loadEnv({ ...validSource, [key]: example[key] })).toBeTruthy();
    },
  );

  it('recusa WEB_ORIGIN sem https: sem ele, o navegador não libera microfone nem câmera', () => {
    const message = errorMessage(() =>
      loadEnv({ ...production, WEB_ORIGIN: 'http://escritorio.exemplo' }),
    );
    expect(message).toContain('- WEB_ORIGIN: ');
    expect(message).toContain('https');
    expect(loadEnv({ ...production, WEB_ORIGIN: 'http://localhost:3000' })).toBeTruthy();
  });
});
