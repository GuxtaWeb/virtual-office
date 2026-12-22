import { Logger } from '@nestjs/common';
import { DEFAULT_AVATAR, randomAvatar } from '@vo/shared';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PlayerDirectory } from './player-directory.js';

function fakePrisma() {
  return {
    office: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    officeMember: { findMany: vi.fn() },
  };
}

function directoryWith(prisma: ReturnType<typeof fakePrisma>) {
  return new PlayerDirectory(prisma as unknown as PrismaService);
}

describe('PlayerDirectory', () => {
  it('getOfficeName lê só o nome do escritório', async () => {
    const prisma = fakePrisma();
    prisma.office.findUnique.mockResolvedValueOnce({ name: 'Escritório Demo' });
    prisma.office.findUnique.mockResolvedValueOnce(null);
    const directory = directoryWith(prisma);

    expect(await directory.getOfficeName('demo-office')).toBe('Escritório Demo');
    expect(await directory.getOfficeName('nao-existe')).toBeNull();
    expect(prisma.office.findUnique).toHaveBeenCalledWith({
      where: { id: 'demo-office' },
      select: { name: true },
    });
  });

  it('getProfile devolve nome e avatar validado', async () => {
    const prisma = fakePrisma();
    const avatar = randomAvatar(() => 0.5);
    prisma.user.findUnique.mockResolvedValueOnce({ displayName: 'Ana', avatar });
    const directory = directoryWith(prisma);

    expect(await directory.getProfile('demo-ana')).toEqual({ displayName: 'Ana', avatar });
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: 'demo-ana' },
      select: { displayName: true, avatar: true },
    });
  });

  it('avatar salvo inválido vira o avatar padrão (com aviso no log), em vez de derrubar o join', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const prisma = fakePrisma();
    prisma.user.findUnique.mockResolvedValueOnce({ displayName: 'Ana', avatar: { skin: 'azul' } });

    expect(await directoryWith(prisma).getProfile('demo-ana')).toEqual({
      displayName: 'Ana',
      avatar: DEFAULT_AVATAR,
    });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('getProfile de usuário inexistente devolve null', async () => {
    const prisma = fakePrisma();
    prisma.user.findUnique.mockResolvedValueOnce(null);
    expect(await directoryWith(prisma).getProfile('sumiu')).toBeNull();
  });

  it('listOfficeIds lista os escritórios de que o usuário é membro', async () => {
    const prisma = fakePrisma();
    prisma.officeMember.findMany.mockResolvedValueOnce([{ officeId: 'a' }, { officeId: 'b' }]);
    expect(await directoryWith(prisma).listOfficeIds('demo-ana')).toEqual(['a', 'b']);
    expect(prisma.officeMember.findMany).toHaveBeenCalledWith({
      where: { userId: 'demo-ana' },
      select: { officeId: true },
    });
  });
});
