import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Prisma } from '@vo/db';
import {
  ACCESS_TOKEN_TTL_SEC,
  avatarAppearanceSchema,
  createDefaultOfficeMap,
  type AvatarAppearance,
} from '@vo/shared';
import { generateToken, hashPassword, sha256, verifyPassword } from '@vo/shared/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AuthCoreModule } from '../../common/auth/auth-core.module.js';
import { AppException } from '../../common/errors/app-exception.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { ConfigModule } from '../../config/config.module.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { testEnv } from '../../testing/test-env.js';
import { OfficesService } from '../offices/offices.service.js';
import { AuthService, personalOfficeName } from './auth.service.js';
import { SessionsService } from './sessions.service.js';

// Espiona o verifyPassword (sem trocar o comportamento) para provar que o argon2 roda
// mesmo quando o e-mail não existe.
vi.mock('@vo/shared/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vo/shared/server')>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

const CREATED_AT = new Date('2026-12-21T15:00:00.000Z');
const META = { userAgent: 'Vitest' };
const AVATAR: AvatarAppearance = {
  skin: 'skin-4',
  hair: { style: 'long', color: 'dark-brown' },
  shirt: { style: 'blazer', color: 'teal' },
  pants: { style: 'chinos', color: 'charcoal' },
  shoes: { style: 'loafers', color: 'black' },
  accessory: { style: 'glasses', color: 'black' },
};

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

interface UserCreateArgs {
  data: { email: string; displayName: string; passwordHash: string; avatar: unknown };
}

describe('AuthService (Prisma mockado)', () => {
  /** Cliente da transação, separado do raiz para saber o que roda dentro dela. */
  const tx = {
    user: { create: vi.fn() },
    office: { create: vi.fn() },
    session: { create: vi.fn() },
  };
  const prisma = {
    $transaction: vi.fn(),
    user: { findUnique: vi.fn() },
    session: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
  };
  let auth: AuthService;
  let jwt: JwtService;

  beforeEach(async () => {
    vi.mocked(verifyPassword).mockClear();
    for (const mock of [
      prisma.$transaction,
      prisma.user.findUnique,
      ...Object.values(prisma.session),
      tx.user.create,
      tx.office.create,
      tx.session.create,
    ]) {
      mock.mockReset();
    }
    prisma.$transaction.mockImplementation((run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    );
    tx.user.create.mockImplementation(async ({ data }: UserCreateArgs) => ({
      id: 'user_1',
      email: data.email,
      displayName: data.displayName,
      avatar: data.avatar,
      createdAt: CREATED_AT,
    }));
    tx.office.create.mockResolvedValue({ id: 'office_1', name: 'x', createdAt: CREATED_AT });
    tx.session.create.mockResolvedValue({ id: 'session_1' });
    prisma.session.create.mockResolvedValue({ id: 'session_1' });
    prisma.session.deleteMany.mockResolvedValue({ count: 0 });

    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot(testEnv()), AuthCoreModule],
      providers: [
        AuthService,
        SessionsService,
        OfficesService,
        { provide: PrismaService, useValue: prisma },
        // O cadastro só usa OfficesService.createWithOwner, que não lê acesso nem mapa.
        { provide: OfficeAccessService, useValue: {} },
        { provide: OfficeMapService, useValue: {} },
      ],
    }).compile();
    auth = moduleRef.get(AuthService);
    jwt = moduleRef.get(JwtService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('o escritório pessoal se chama "Escritório de {displayName}"', () => {
    expect(personalOfficeName('Carla')).toBe('Escritório de Carla');
  });

  describe('register', () => {
    const input = { email: 'carla@exemplo.com', password: 'segredo-forte-1', displayName: 'Carla' };

    it('cria, numa transação, o usuário, o escritório pessoal com o mapa padrão v1 (OWNER) e a sessão', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const issued = await auth.register(input, META);

      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(tx.user.create).toHaveBeenCalledOnce();
      expect(tx.office.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            name: 'Escritório de Carla',
            currentMapVersion: 1,
            maps: { create: { version: 1, data: createDefaultOfficeMap(), createdById: 'user_1' } },
            members: { create: { userId: 'user_1', role: 'OWNER' } },
          },
        }),
      );
      expect(tx.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'user_1',
            tokenHash: sha256(issued.refreshToken),
          }),
        }),
      );
      // Nada é gravado fora da transação.
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('guarda a senha em argon2id (nunca em claro) e sorteia um avatar válido', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await auth.register(input, META);

      const { data } = tx.user.create.mock.calls[0]![0] as UserCreateArgs;
      expect(data.email).toBe('carla@exemplo.com');
      expect(data.displayName).toBe('Carla');
      expect(data.passwordHash).toMatch(/^\$argon2id\$v=19\$/);
      expect(data.passwordHash).not.toContain(input.password);
      await expect(verifyPassword(data.passwordHash, input.password)).resolves.toBe(true);
      expect(avatarAppearanceSchema.safeParse(data.avatar).success).toBe(true);
    });

    it('devolve o AuthResponse: access token de 900 s com sub e email, e o UserDto sem o hash', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const issued = await auth.register(input, META);

      expect(issued.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(issued.auth.expiresIn).toBe(ACCESS_TOKEN_TTL_SEC);
      const payload = jwt.verify<{ sub: string; email: string; iat: number; exp: number }>(
        issued.auth.accessToken,
      );
      expect(payload).toMatchObject({ sub: 'user_1', email: 'carla@exemplo.com' });
      expect(payload.exp - payload.iat).toBe(ACCESS_TOKEN_TTL_SEC);
      const { data } = tx.user.create.mock.calls[0]![0] as UserCreateArgs;
      expect(issued.auth.user).toEqual({
        id: 'user_1',
        email: 'carla@exemplo.com',
        displayName: 'Carla',
        avatar: data.avatar,
        createdAt: CREATED_AT.toISOString(),
      });
      expect(JSON.stringify(issued.auth)).not.toMatch(/passwordHash|argon2id/);
    });

    it('e-mail já cadastrado → EMAIL_TAKEN (409), sem abrir a transação', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'user_x' });

      const error = await rejection(auth.register(input, META));

      expect(error.code).toBe('EMAIL_TAKEN');
      expect(error.getStatus()).toBe(409);
      expect(error.toBody().message).toBe('Este e-mail já está cadastrado.');
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('perdeu a corrida pelo e-mail (P2002 na transação) → EMAIL_TAKEN', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'user_x' });
      prisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      const error = await rejection(auth.register(input, META));

      expect(error.code).toBe('EMAIL_TAKEN');
    });

    it('P2002 que não é do e-mail não vira EMAIL_TAKEN: o erro original segue', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      const original = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      });
      prisma.$transaction.mockRejectedValue(original);

      await expect(auth.register(input, META)).rejects.toBe(original);
    });
  });

  describe('login', () => {
    let passwordHash: string;

    beforeAll(async () => {
      passwordHash = await hashPassword('demo12345');
    });

    function storedUser() {
      return {
        id: 'demo-ana',
        email: 'ana@demo.local',
        displayName: 'Ana',
        avatar: AVATAR,
        createdAt: CREATED_AT,
        passwordHash,
      };
    }

    it('com a senha certa abre uma sessão nova (família nova) e devolve o AuthResponse sem o hash', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser());

      const issued = await auth.login({ email: 'ana@demo.local', password: 'demo12345' }, META);

      expect(prisma.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'ana@demo.local' } }),
      );
      expect(prisma.session.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: 'demo-ana',
            tokenHash: sha256(issued.refreshToken),
          }),
        }),
      );
      expect(issued.auth.user).toEqual({
        id: 'demo-ana',
        email: 'ana@demo.local',
        displayName: 'Ana',
        avatar: AVATAR,
        createdAt: CREATED_AT.toISOString(),
      });
      expect(jwt.verify(issued.auth.accessToken)).toMatchObject({
        sub: 'demo-ana',
        email: 'ana@demo.local',
      });
      expect(JSON.stringify(issued.auth)).not.toMatch(/passwordHash|argon2id/);
    });

    it('apaga as sessões vencidas de quem entra', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser());

      await auth.login({ email: 'ana@demo.local', password: 'demo12345' }, META);

      expect(prisma.session.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'demo-ana', expiresAt: { lt: expect.any(Date) } },
      });
    });

    it('senha errada → INVALID_CREDENTIALS (401), sem abrir sessão', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser());

      const error = await rejection(
        auth.login({ email: 'ana@demo.local', password: 'senha-errada' }, META),
      );

      expect(error.code).toBe('INVALID_CREDENTIALS');
      expect(error.getStatus()).toBe(401);
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('e-mail inexistente → o mesmo INVALID_CREDENTIALS da senha errada, com a mesma mensagem', async () => {
      prisma.user.findUnique.mockResolvedValue(storedUser());
      const wrongPassword = await rejection(
        auth.login({ email: 'ana@demo.local', password: 'senha-errada' }, META),
      );
      prisma.user.findUnique.mockResolvedValue(null);
      const unknownEmail = await rejection(
        auth.login({ email: 'ninguem@demo.local', password: 'senha-errada' }, META),
      );

      expect(unknownEmail.toBody()).toEqual(wrongPassword.toBody());
      expect(unknownEmail.toBody()).toEqual({
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha incorretos.',
      });
      expect(prisma.session.create).not.toHaveBeenCalled();
    });

    it('e-mail inexistente também roda o argon2, para o tempo não revelar se o e-mail existe', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await rejection(auth.login({ email: 'ninguem@demo.local', password: 'qualquer' }, META));

      expect(verifyPassword).toHaveBeenCalledOnce();
      const [hash, password] = vi.mocked(verifyPassword).mock.calls[0]!;
      expect(hash).toMatch(/^\$argon2id\$v=19\$/);
      expect(password).toBe('qualquer');
    });
  });

  describe('refresh e logout', () => {
    it('refresh gira o token e devolve o AuthResponse do dono da sessão', async () => {
      const token = generateToken();
      prisma.session.findUnique.mockResolvedValue({
        id: 'session_1',
        userId: 'demo-ana',
        family: 'family_1',
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        user: {
          id: 'demo-ana',
          email: 'ana@demo.local',
          displayName: 'Ana',
          avatar: AVATAR,
          createdAt: CREATED_AT,
        },
      });
      prisma.$transaction.mockImplementation(async (run: (client: unknown) => Promise<unknown>) =>
        run({
          session: {
            create: vi.fn().mockResolvedValue({ id: 'session_2' }),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          },
        }),
      );

      const issued = await auth.refresh(token, META);

      expect(issued.refreshToken).not.toBe(token);
      expect(issued.auth.user.id).toBe('demo-ana');
      expect(jwt.verify(issued.auth.accessToken)).toMatchObject({ sub: 'demo-ana' });
    });

    it('refresh sem cookie → UNAUTHORIZED', async () => {
      const error = await rejection(auth.refresh(undefined, META));
      expect(error.code).toBe('UNAUTHORIZED');
    });

    it('logout revoga a família do token', async () => {
      prisma.session.findUnique.mockResolvedValue({ family: 'family_1' });
      prisma.session.updateMany.mockResolvedValue({ count: 1 });

      await auth.logout(generateToken());

      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { family: 'family_1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('logout sem cookie não faz nada e não falha', async () => {
      await expect(auth.logout(undefined)).resolves.toBeUndefined();
      expect(prisma.session.findUnique).not.toHaveBeenCalled();
    });
  });
});
