import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { REFRESH_TOKEN_TTL_DAYS } from '@vo/shared';
import { generateToken, sha256 } from '@vo/shared/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { SessionsService } from './sessions.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-21T15:00:00.000Z');
const META = { userAgent: 'Vitest' };

const SESSION_USER = {
  id: 'user_1',
  email: 'ana@demo.local',
  displayName: 'Ana',
  avatar: { skin: 'skin-4' },
  createdAt: new Date('2026-12-01T00:00:00.000Z'),
};

function storedSession(overrides: Record<string, unknown> = {}) {
  return {
    id: 'session_1',
    userId: 'user_1',
    family: 'family_1',
    expiresAt: new Date(NOW.getTime() + 10 * DAY_MS),
    revokedAt: null,
    replacedById: null,
    user: SESSION_USER,
    ...overrides,
  };
}

async function rejection(promise: Promise<unknown>): Promise<AppException> {
  const error = await promise.then(
    () => {
      throw new Error('era esperado que rejeitasse');
    },
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AppException);
  return error as AppException;
}

describe('SessionsService (Prisma mockado)', () => {
  /** Cliente da transação, separado do cliente raiz para saber o que roda dentro dela. */
  const tx = { session: { create: vi.fn(), updateMany: vi.fn() } };
  const prisma = {
    $transaction: vi.fn(),
    session: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  };
  let sessions: SessionsService;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    for (const mock of [
      prisma.$transaction,
      ...Object.values(prisma.session),
      ...Object.values(tx.session),
    ]) {
      mock.mockReset();
    }
    prisma.$transaction.mockImplementation((run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    );
    tx.session.create.mockResolvedValue({ id: 'session_2' });
    tx.session.updateMany.mockResolvedValue({ count: 1 });
    prisma.session.updateMany.mockResolvedValue({ count: 1 });
    prisma.session.deleteMany.mockResolvedValue({ count: 0 });

    const moduleRef = await Test.createTestingModule({
      providers: [SessionsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    sessions = moduleRef.get(SessionsService);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('issue', () => {
    it('gera um token opaco base64url de 43 caracteres e salva só o sha256, por 30 dias', async () => {
      const db = { session: { create: vi.fn().mockResolvedValue({ id: 'session_1' }) } };

      const token = await sessions.issue(db as never, 'user_1', META);

      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const { data } = db.session.create.mock.calls[0]![0] as { data: Record<string, unknown> };
      expect(data).toEqual({
        userId: 'user_1',
        tokenHash: sha256(token),
        family: expect.any(String),
        expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_TTL_DAYS * DAY_MS),
        userAgent: 'Vitest',
      });
      expect(JSON.stringify(data)).not.toContain(token);
    });

    it('cada login abre uma família nova', async () => {
      const db = { session: { create: vi.fn().mockResolvedValue({ id: 'session_1' }) } };

      await sessions.issue(db as never, 'user_1', META);
      await sessions.issue(db as never, 'user_1', META);

      const families = db.session.create.mock.calls.map(
        ([args]) => (args as { data: { family: string } }).data.family,
      );
      expect(new Set(families).size).toBe(2);
    });

    it('usa o cliente recebido (a transação do cadastro), não o cliente raiz', async () => {
      const db = { session: { create: vi.fn().mockResolvedValue({ id: 'session_1' }) } };

      await sessions.issue(db as never, 'user_1', META);

      expect(db.session.create).toHaveBeenCalledOnce();
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('corta um User-Agent enorme e aceita a falta dele', async () => {
      const db = { session: { create: vi.fn().mockResolvedValue({ id: 'session_1' }) } };

      await sessions.issue(db as never, 'user_1', { userAgent: 'x'.repeat(5_000) });
      await sessions.issue(db as never, 'user_1', { userAgent: null });

      const agents = db.session.create.mock.calls.map(
        ([args]) => (args as { data: { userAgent: string | null } }).data.userAgent,
      );
      expect(agents[0]).toHaveLength(512);
      expect(agents[1]).toBeNull();
    });
  });

  describe('rotate', () => {
    it('busca a sessão pelo sha256 do token, nunca pelo valor original', async () => {
      const token = generateToken();
      prisma.session.findUnique.mockResolvedValue(storedSession());

      await sessions.rotate(token, META);

      expect(prisma.session.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { tokenHash: sha256(token) } }),
      );
    });

    it('gira numa transação: cria a sessão seguinte na mesma família e revoga a anterior com replacedById', async () => {
      prisma.session.findUnique.mockResolvedValue(storedSession());

      const rotated = await sessions.rotate(generateToken(), META);

      expect(rotated.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(tx.session.create).toHaveBeenCalledWith({
        data: {
          userId: 'user_1',
          tokenHash: sha256(rotated.token),
          family: 'family_1',
          expiresAt: new Date(NOW.getTime() + REFRESH_TOKEN_TTL_DAYS * DAY_MS),
          userAgent: 'Vitest',
        },
        select: { id: true },
      });
      expect(tx.session.updateMany).toHaveBeenCalledWith({
        where: { id: 'session_1', revokedAt: null },
        data: { revokedAt: NOW, replacedById: 'session_2' },
      });
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('devolve o dono da sessão, para montar o AuthResponse', async () => {
      prisma.session.findUnique.mockResolvedValue(storedSession());

      const rotated = await sessions.rotate(generateToken(), META);

      expect(rotated.user).toEqual(SESSION_USER);
    });

    it.each([
      ['ausente', undefined],
      ['vazio', ''],
      ['curto demais', 'abc'],
      ['longo demais', 'a'.repeat(500)],
      ['com caracteres fora do base64url', 'token com espaço e ç acento!!'],
    ])('token %s → UNAUTHORIZED, sem consultar o banco', async (_label, token) => {
      const error = await rejection(sessions.rotate(token, META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(error.getStatus()).toBe(401);
      expect(prisma.session.findUnique).not.toHaveBeenCalled();
    });

    it('token desconhecido → UNAUTHORIZED, sem escrever nada', async () => {
      prisma.session.findUnique.mockResolvedValue(null);

      const error = await rejection(sessions.rotate(generateToken(), META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('token vencido → UNAUTHORIZED, sem girar nem revogar', async () => {
      prisma.session.findUnique.mockResolvedValue(storedSession({ expiresAt: NOW }));

      const error = await rejection(sessions.rotate(generateToken(), META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('Review Focus 3: token já girado reapresentado revoga a família inteira e responde UNAUTHORIZED', async () => {
      prisma.session.findUnique.mockResolvedValue(
        storedSession({ revokedAt: new Date(NOW.getTime() - 60_000), replacedById: 'session_2' }),
      );

      const error = await rejection(sessions.rotate(generateToken(), META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { family: 'family_1', revokedAt: null },
        data: { revokedAt: NOW },
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('token revogado no logout reapresentado → UNAUTHORIZED (e a família continua revogada)', async () => {
      prisma.session.findUnique.mockResolvedValue(
        storedSession({ revokedAt: new Date(NOW.getTime() - 60_000) }),
      );

      const error = await rejection(sessions.rotate(generateToken(), META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { family: 'family_1', revokedAt: null },
        data: { revokedAt: NOW },
      });
    });

    it('corrida: se outra requisição girou o mesmo token primeiro, desfaz a sessão nova, revoga a família e responde UNAUTHORIZED', async () => {
      prisma.session.findUnique.mockResolvedValue(storedSession());
      tx.session.updateMany.mockResolvedValue({ count: 0 });
      let rolledBack = false;
      prisma.$transaction.mockImplementation(
        async (run: (client: typeof tx) => Promise<unknown>) => {
          try {
            return await run(tx);
          } catch (error) {
            rolledBack = true;
            throw error;
          }
        },
      );

      const error = await rejection(sessions.rotate(generateToken(), META));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(rolledBack).toBe(true);
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { family: 'family_1', revokedAt: null },
        data: { revokedAt: NOW },
      });
    });

    it('erro inesperado do banco na rotação é repassado, sem revogar a família', async () => {
      prisma.session.findUnique.mockResolvedValue(storedSession());
      prisma.$transaction.mockRejectedValue(new Error('connection terminated'));

      await expect(sessions.rotate(generateToken(), META)).rejects.toThrow('connection terminated');
      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('revoke (logout)', () => {
    it('revoga a família do token', async () => {
      const token = generateToken();
      prisma.session.findUnique.mockResolvedValue({ family: 'family_1' });

      await sessions.revoke(token);

      expect(prisma.session.findUnique).toHaveBeenCalledWith({
        where: { tokenHash: sha256(token) },
        select: { family: true },
      });
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { family: 'family_1', revokedAt: null },
        data: { revokedAt: NOW },
      });
    });

    it('token desconhecido não faz nada', async () => {
      prisma.session.findUnique.mockResolvedValue(null);

      await sessions.revoke(generateToken());

      expect(prisma.session.updateMany).not.toHaveBeenCalled();
    });

    it('token ausente ou malformado não consulta o banco', async () => {
      await sessions.revoke(undefined);
      await sessions.revoke('???');

      expect(prisma.session.findUnique).not.toHaveBeenCalled();
    });
  });

  it('purgeExpired apaga só as sessões vencidas do usuário', async () => {
    await sessions.purgeExpired('user_1');

    expect(prisma.session.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'user_1', expiresAt: { lt: NOW } },
    });
  });
});
