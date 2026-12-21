import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Prisma } from '@vo/db';
import { DEFAULT_AVATAR, type AvatarAppearance } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { USER_DTO_SELECT, UsersService, type UserRow } from './users.service.js';

const AVATAR: AvatarAppearance = {
  skin: 'skin-4',
  hair: { style: 'long', color: 'dark-brown' },
  shirt: { style: 'blazer', color: 'teal' },
  pants: { style: 'chinos', color: 'charcoal' },
  shoes: { style: 'loafers', color: 'black' },
  accessory: { style: 'glasses', color: 'black' },
};

function userRow(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 'user_1',
    email: 'ana@demo.local',
    displayName: 'Ana',
    avatar: AVATAR,
    createdAt: new Date('2026-12-21T15:00:00.000Z'),
    ...overrides,
  };
}

describe('UsersService.toDto', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('copia só os campos públicos, com createdAt em ISO 8601 UTC', () => {
    expect(UsersService.toDto(userRow())).toEqual({
      id: 'user_1',
      email: 'ana@demo.local',
      displayName: 'Ana',
      avatar: AVATAR,
      createdAt: '2026-12-21T15:00:00.000Z',
    });
  });

  it('nunca expõe o hash da senha, mesmo quando a linha vem com ele', () => {
    const row = {
      ...userRow(),
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaGhhc2hoYXNo',
      updatedAt: new Date(),
    };

    const dto = UsersService.toDto(row);

    expect(dto).not.toHaveProperty('passwordHash');
    expect(dto).not.toHaveProperty('updatedAt');
    expect(JSON.stringify(dto)).not.toContain('argon2id');
  });

  it('descarta campos extras guardados no JSON do avatar', () => {
    const dto = UsersService.toDto(userRow({ avatar: { ...AVATAR, extra: 'x' } }));
    expect(dto.avatar).toEqual(AVATAR);
  });

  it('avatar salvo inválido vira uma cópia do DEFAULT_AVATAR, e o perfil continua abrindo', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const dto = UsersService.toDto(userRow({ avatar: { skin: 'verde' } }));

    expect(dto.avatar).toEqual(DEFAULT_AVATAR);
    expect(dto.avatar).not.toBe(DEFAULT_AVATAR);
    expect(warn).toHaveBeenCalledOnce();
  });
});

const NEW_AVATAR: AvatarAppearance = {
  skin: 'skin-7',
  hair: { style: 'buzz', color: 'black' },
  shirt: { style: 'hoodie', color: 'purple' },
  pants: { style: 'shorts', color: 'olive' },
  shoes: { style: 'sandals', color: 'yellow' },
  accessory: { style: 'cap', color: 'red' },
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

function recordNotFound(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('No record was found for an update.', {
    code: 'P2025',
    clientVersion: 'test',
  });
}

describe('UsersService (Prisma mockado)', () => {
  const prisma = { user: { findUnique: vi.fn(), update: vi.fn() } };
  const events = { emit: vi.fn() };
  let users: UsersService;

  beforeEach(async () => {
    prisma.user.findUnique.mockReset();
    prisma.user.update.mockReset();
    events.emit.mockReset().mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: prisma },
        { provide: DomainEvents, useValue: events },
      ],
    }).compile();
    users = moduleRef.get(UsersService);
  });

  describe('getMe', () => {
    it('busca só os campos do UserDto e devolve o perfil', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());

      await expect(users.getMe('user_1')).resolves.toEqual(UsersService.toDto(userRow()));
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'user_1' },
        select: USER_DTO_SELECT,
      });
    });

    it('token válido de um usuário que não existe mais → UNAUTHORIZED (401)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const error = await rejection(users.getMe('user_x'));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(error.getStatus()).toBe(401);
    });
  });

  describe('updateMe', () => {
    it('muda o displayName, devolve o perfil novo e publica user.profile-updated', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.user.update.mockResolvedValue(userRow({ displayName: 'Ana Paula' }));

      const dto = await users.updateMe('user_1', { displayName: 'Ana Paula' });

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user_1' },
        data: { displayName: 'Ana Paula' },
        select: USER_DTO_SELECT,
      });
      expect(dto.displayName).toBe('Ana Paula');
      expect(events.emit).toHaveBeenCalledWith('user.profile-updated', {
        userId: 'user_1',
        displayName: 'Ana Paula',
        avatar: AVATAR,
      });
    });

    it('publica depois de salvar, e só responde quando os assinantes terminam', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.user.update.mockResolvedValue(userRow({ displayName: 'Ana Paula' }));
      let finished = false;
      events.emit.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        finished = true;
      });

      await users.updateMe('user_1', { displayName: 'Ana Paula' });

      expect(finished).toBe(true);
      expect(prisma.user.update.mock.invocationCallOrder[0]).toBeLessThan(
        events.emit.mock.invocationCallOrder[0]!,
      );
    });

    it('com o mesmo nome não grava nem publica nada', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());

      await expect(users.updateMe('user_1', { displayName: 'Ana' })).resolves.toEqual(
        UsersService.toDto(userRow()),
      );
      expect(prisma.user.update).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('usuário que não existe mais → UNAUTHORIZED, sem publicar', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const error = await rejection(users.updateMe('user_x', { displayName: 'Outra' }));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('usuário apagado entre a leitura e a escrita (P2025) → UNAUTHORIZED, sem publicar', async () => {
      prisma.user.findUnique.mockResolvedValue(userRow());
      prisma.user.update.mockRejectedValue(recordNotFound());

      const error = await rejection(users.updateMe('user_1', { displayName: 'Outra' }));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(events.emit).not.toHaveBeenCalled();
    });
  });

  describe('updateAvatar', () => {
    it('salva a aparência inteira, devolve o perfil e publica user.profile-updated { userId, displayName, avatar }', async () => {
      prisma.user.update.mockResolvedValue(userRow({ avatar: NEW_AVATAR }));

      const dto = await users.updateAvatar('user_1', NEW_AVATAR);

      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user_1' },
        data: { avatar: NEW_AVATAR },
        select: USER_DTO_SELECT,
      });
      expect(dto).toEqual(UsersService.toDto(userRow({ avatar: NEW_AVATAR })));
      expect(events.emit).toHaveBeenCalledOnce();
      expect(events.emit).toHaveBeenCalledWith('user.profile-updated', {
        userId: 'user_1',
        displayName: 'Ana',
        avatar: NEW_AVATAR,
      });
    });

    it('usuário que não existe mais (P2025) → UNAUTHORIZED, sem publicar', async () => {
      prisma.user.update.mockRejectedValue(recordNotFound());

      const error = await rejection(users.updateAvatar('user_x', NEW_AVATAR));

      expect(error.code).toBe('UNAUTHORIZED');
      expect(events.emit).not.toHaveBeenCalled();
    });

    it('erro inesperado do banco é repassado, sem publicar', async () => {
      prisma.user.update.mockRejectedValue(new Error('connection terminated'));

      await expect(users.updateAvatar('user_1', NEW_AVATAR)).rejects.toThrow(
        'connection terminated',
      );
      expect(events.emit).not.toHaveBeenCalled();
    });
  });
});
