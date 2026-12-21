import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppException } from '../errors/app-exception.js';
import { OfficeAccessService } from './office-access.service.js';

describe('OfficeAccessService (Prisma mockado)', () => {
  const prisma = { officeMember: { findUnique: vi.fn() } };
  let access: OfficeAccessService;

  beforeEach(async () => {
    prisma.officeMember.findUnique.mockReset();
    const moduleRef = await Test.createTestingModule({
      providers: [OfficeAccessService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    access = moduleRef.get(OfficeAccessService);
  });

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

  it('getRole consulta pela chave (officeId, userId) e devolve o papel', async () => {
    prisma.officeMember.findUnique.mockResolvedValue({ role: 'ADMIN' });

    await expect(access.getRole('office_1', 'user_1')).resolves.toBe('ADMIN');
    expect(prisma.officeMember.findUnique).toHaveBeenCalledWith({
      where: { officeId_userId: { officeId: 'office_1', userId: 'user_1' } },
      select: { role: true },
    });
  });

  it('getRole devolve null para quem não é membro', async () => {
    prisma.officeMember.findUnique.mockResolvedValue(null);
    await expect(access.getRole('office_1', 'user_x')).resolves.toBeNull();
  });

  it('requireRole: quem não é membro dá NOT_FOUND (não revela que o escritório existe)', async () => {
    prisma.officeMember.findUnique.mockResolvedValue(null);
    const error = await rejection(access.requireRole('office_1', 'user_x'));
    expect(error.code).toBe('NOT_FOUND');
    expect(error.getStatus()).toBe(404);
  });

  it("requireRole: MEMBER com allowed ['OWNER','ADMIN'] dá FORBIDDEN", async () => {
    prisma.officeMember.findUnique.mockResolvedValue({ role: 'MEMBER' });
    const error = await rejection(access.requireRole('office_1', 'user_1', ['OWNER', 'ADMIN']));
    expect(error.code).toBe('FORBIDDEN');
    expect(error.getStatus()).toBe(403);
  });

  it('requireRole sem allowed aceita qualquer membro e devolve o papel', async () => {
    prisma.officeMember.findUnique.mockResolvedValue({ role: 'MEMBER' });
    await expect(access.requireRole('office_1', 'user_1')).resolves.toBe('MEMBER');
  });

  it('requireRole com papel permitido devolve o papel', async () => {
    prisma.officeMember.findUnique.mockResolvedValue({ role: 'OWNER' });
    await expect(access.requireRole('office_1', 'user_1', ['OWNER', 'ADMIN'])).resolves.toBe(
      'OWNER',
    );
  });
});
