import { Test } from '@nestjs/testing';
import { createDefaultOfficeMap, officeMapSchema } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficesService } from './offices.service.js';

const CREATED_AT = new Date('2026-12-21T15:00:00.000Z');

describe('OfficesService.createWithOwner (Prisma mockado)', () => {
  const db = { office: { create: vi.fn() } };
  let offices: OfficesService;

  beforeEach(async () => {
    db.office.create.mockReset().mockResolvedValue({
      id: 'office_1',
      name: 'Escritório de Ana',
      createdAt: CREATED_AT,
    });
    const moduleRef = await Test.createTestingModule({ providers: [OfficesService] }).compile();
    offices = moduleRef.get(OfficesService);
  });

  it('cria o escritório com o mapa padrão na versão 1 e quem cria como OWNER, numa escrita só', async () => {
    await offices.createWithOwner(db as never, 'user_1', 'Escritório de Ana');

    expect(db.office.create).toHaveBeenCalledOnce();
    expect(db.office.create).toHaveBeenCalledWith({
      data: {
        name: 'Escritório de Ana',
        currentMapVersion: 1,
        maps: { create: { version: 1, data: createDefaultOfficeMap(), createdById: 'user_1' } },
        members: { create: { userId: 'user_1', role: 'OWNER' } },
      },
      select: { id: true, name: true, createdAt: true },
    });
  });

  it('grava um mapa que passa no officeMapSchema', async () => {
    await offices.createWithOwner(db as never, 'user_1', 'Escritório de Ana');

    const { data } = db.office.create.mock.calls[0]![0] as {
      data: { maps: { create: { data: unknown } } };
    };
    expect(officeMapSchema.safeParse(data.maps.create.data).success).toBe(true);
  });

  it('devolve o OfficeDto de quem criou: OWNER, 1 membro, createdAt em ISO', async () => {
    const dto = await offices.createWithOwner(db as never, 'user_1', 'Escritório de Ana');

    expect(dto).toEqual({
      id: 'office_1',
      name: 'Escritório de Ana',
      role: 'OWNER',
      memberCount: 1,
      createdAt: '2026-12-21T15:00:00.000Z',
    });
  });
});
