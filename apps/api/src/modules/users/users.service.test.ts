import { Logger } from '@nestjs/common';
import { DEFAULT_AVATAR, type AvatarAppearance } from '@vo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UsersService, type UserRow } from './users.service.js';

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
