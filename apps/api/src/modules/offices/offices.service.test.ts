import { Test } from '@nestjs/testing';
import { createDefaultOfficeMap, officeMapSchema } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { OfficesService } from './offices.service.js';

const CREATED_AT = new Date('2026-12-21T15:00:00.000Z');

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

describe('OfficesService (Prisma mockado)', () => {
  /** Cliente da transação, separado do raiz para saber o que roda dentro dela. */
  const tx = { office: { create: vi.fn() } };
  const prisma = {
    $transaction: vi.fn(),
    office: { create: vi.fn(), findUnique: vi.fn() },
    officeMember: { findMany: vi.fn(), findUnique: vi.fn() },
  };
  const maps = { getCurrent: vi.fn() };
  let offices: OfficesService;

  beforeEach(async () => {
    for (const mock of [
      tx.office.create,
      prisma.$transaction,
      prisma.office.create,
      prisma.office.findUnique,
      prisma.officeMember.findMany,
      prisma.officeMember.findUnique,
      maps.getCurrent,
    ]) {
      mock.mockReset();
    }
    const created = { id: 'office_1', name: 'Escritório de Ana', createdAt: CREATED_AT };
    tx.office.create.mockResolvedValue(created);
    prisma.office.create.mockResolvedValue(created);
    prisma.$transaction.mockImplementation((run: (client: typeof tx) => Promise<unknown>) =>
      run(tx),
    );

    // OfficeAccessService real: o 404 para quem não é membro vem da regra de verdade.
    const moduleRef = await Test.createTestingModule({
      providers: [
        OfficesService,
        OfficeAccessService,
        { provide: PrismaService, useValue: prisma },
        { provide: OfficeMapService, useValue: maps },
      ],
    }).compile();
    offices = moduleRef.get(OfficesService);
  });

  describe('createWithOwner', () => {
    it('cria o escritório com o mapa padrão na versão 1 e quem cria como OWNER, numa escrita só', async () => {
      await offices.createWithOwner(tx as never, 'user_1', 'Escritório de Ana');

      expect(tx.office.create).toHaveBeenCalledOnce();
      expect(tx.office.create).toHaveBeenCalledWith({
        data: {
          name: 'Escritório de Ana',
          currentMapVersion: 1,
          maps: { create: { version: 1, data: createDefaultOfficeMap(), createdById: 'user_1' } },
          members: { create: { userId: 'user_1', role: 'OWNER' } },
        },
        select: { id: true, name: true, createdAt: true },
      });
      expect(prisma.office.create).not.toHaveBeenCalled();
    });

    it('grava um mapa que passa no officeMapSchema', async () => {
      await offices.createWithOwner(tx as never, 'user_1', 'Escritório de Ana');

      const { data } = tx.office.create.mock.calls[0]![0] as {
        data: { maps: { create: { data: unknown } } };
      };
      expect(officeMapSchema.safeParse(data.maps.create.data).success).toBe(true);
    });

    it('devolve o OfficeDto de quem criou: OWNER, 1 membro, createdAt em ISO', async () => {
      const dto = await offices.createWithOwner(tx as never, 'user_1', 'Escritório de Ana');

      expect(dto).toEqual({
        id: 'office_1',
        name: 'Escritório de Ana',
        role: 'OWNER',
        memberCount: 1,
        createdAt: '2026-12-21T15:00:00.000Z',
      });
    });
  });

  describe('create (POST /offices)', () => {
    it('cria numa transação, com o mapa padrão v1 e quem cria como OWNER', async () => {
      const dto = await offices.create('user_1', { name: 'Escritório de Ana' });

      expect(prisma.$transaction).toHaveBeenCalledOnce();
      expect(tx.office.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Escritório de Ana',
            currentMapVersion: 1,
            members: { create: { userId: 'user_1', role: 'OWNER' } },
          }),
        }),
      );
      expect(dto).toEqual({
        id: 'office_1',
        name: 'Escritório de Ana',
        role: 'OWNER',
        memberCount: 1,
        createdAt: '2026-12-21T15:00:00.000Z',
      });
    });
  });

  describe('listForUser (GET /offices)', () => {
    it('lista os escritórios de que o usuário é membro, com o papel dele e o total de membros', async () => {
      prisma.officeMember.findMany.mockResolvedValue([
        {
          role: 'OWNER',
          office: {
            id: 'office_1',
            name: 'Escritório de Ana',
            createdAt: CREATED_AT,
            _count: { members: 1 },
          },
        },
        {
          role: 'MEMBER',
          office: {
            id: 'demo-office',
            name: 'Escritório Demo',
            createdAt: new Date('2026-12-20T09:00:00.000Z'),
            _count: { members: 2 },
          },
        },
      ]);

      const list = await offices.listForUser('user_1');

      expect(list).toEqual([
        {
          id: 'office_1',
          name: 'Escritório de Ana',
          role: 'OWNER',
          memberCount: 1,
          createdAt: '2026-12-21T15:00:00.000Z',
        },
        {
          id: 'demo-office',
          name: 'Escritório Demo',
          role: 'MEMBER',
          memberCount: 2,
          createdAt: '2026-12-20T09:00:00.000Z',
        },
      ]);
    });

    it('filtra pelo usuário, conta os membros e ordena pela entrada (o escritório pessoal primeiro)', async () => {
      prisma.officeMember.findMany.mockResolvedValue([]);

      await expect(offices.listForUser('user_1')).resolves.toEqual([]);

      expect(prisma.officeMember.findMany).toHaveBeenCalledWith({
        where: { userId: 'user_1' },
        orderBy: [{ joinedAt: 'asc' }, { officeId: 'asc' }],
        select: {
          role: true,
          office: {
            select: {
              id: true,
              name: true,
              createdAt: true,
              _count: { select: { members: true } },
            },
          },
        },
      });
    });
  });

  describe('getDetail (GET /offices/:id)', () => {
    const map = createDefaultOfficeMap();

    beforeEach(() => {
      prisma.office.findUnique.mockResolvedValue({
        id: 'demo-office',
        name: 'Escritório Demo',
        createdAt: CREATED_AT,
        _count: { members: 2 },
      });
      maps.getCurrent.mockResolvedValue({ version: 3, map });
    });

    it('devolve o OfficeDto com o papel de quem pede, a versão atual do mapa e o mapa do OfficeMapService', async () => {
      prisma.officeMember.findUnique.mockResolvedValue({ role: 'MEMBER' });

      const detail = await offices.getDetail('demo-office', 'demo-bruno');

      expect(detail).toEqual({
        id: 'demo-office',
        name: 'Escritório Demo',
        role: 'MEMBER',
        memberCount: 2,
        createdAt: '2026-12-21T15:00:00.000Z',
        mapVersion: 3,
        map,
      });
      expect(prisma.officeMember.findUnique).toHaveBeenCalledWith({
        where: { officeId_userId: { officeId: 'demo-office', userId: 'demo-bruno' } },
        select: { role: true },
      });
      expect(maps.getCurrent).toHaveBeenCalledWith('demo-office');
    });

    it('quem não é membro → NOT_FOUND (404), sem ler o escritório nem o mapa', async () => {
      prisma.officeMember.findUnique.mockResolvedValue(null);

      const error = await rejection(offices.getDetail('demo-office', 'estranho'));

      expect(error.code).toBe('NOT_FOUND');
      expect(error.getStatus()).toBe(404);
      expect(prisma.office.findUnique).not.toHaveBeenCalled();
      expect(maps.getCurrent).not.toHaveBeenCalled();
    });

    it('escritório apagado entre a checagem de acesso e a leitura → NOT_FOUND', async () => {
      prisma.officeMember.findUnique.mockResolvedValue({ role: 'OWNER' });
      prisma.office.findUnique.mockResolvedValue(null);

      const error = await rejection(offices.getDetail('demo-office', 'demo-ana'));

      expect(error.code).toBe('NOT_FOUND');
      expect(maps.getCurrent).not.toHaveBeenCalled();
    });
  });
});
