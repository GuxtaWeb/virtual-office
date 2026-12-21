import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createDefaultOfficeMap } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppException } from '../errors/app-exception.js';
import { OfficeMapService } from './office-map.service.js';

describe('OfficeMapService (Prisma mockado)', () => {
  const prisma = {
    office: { findUnique: vi.fn() },
    officeMap: { findUnique: vi.fn() },
  };
  let maps: OfficeMapService;

  beforeEach(async () => {
    prisma.office.findUnique.mockReset();
    prisma.officeMap.findUnique.mockReset();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [OfficeMapService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    maps = moduleRef.get(OfficeMapService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function storeVersion(version: number, data: unknown = createDefaultOfficeMap()): void {
    prisma.office.findUnique.mockResolvedValue({ currentMapVersion: version });
    prisma.officeMap.findUnique.mockResolvedValue({ data });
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

  it('lê Office.currentMapVersion, busca essa versão e devolve o mapa validado', async () => {
    storeVersion(3);

    const current = await maps.getCurrent('office_1');

    expect(current.version).toBe(3);
    expect(current.map).toEqual(createDefaultOfficeMap());
    expect(prisma.office.findUnique).toHaveBeenCalledWith({
      where: { id: 'office_1' },
      select: { currentMapVersion: true },
    });
    expect(prisma.officeMap.findUnique).toHaveBeenCalledWith({
      where: { officeId_version: { officeId: 'office_1', version: 3 } },
      select: { data: true },
    });
  });

  it('usa o cache enquanto a versão não muda', async () => {
    storeVersion(1);
    const first = await maps.getCurrent('office_1');
    const second = await maps.getCurrent('office_1');

    expect(second).toBe(first);
    expect(prisma.office.findUnique).toHaveBeenCalledTimes(2);
    expect(prisma.officeMap.findUnique).toHaveBeenCalledTimes(1);
  });

  it('busca de novo quando a versão atual muda', async () => {
    storeVersion(1);
    await maps.getCurrent('office_1');
    storeVersion(2);

    const current = await maps.getCurrent('office_1');

    expect(current.version).toBe(2);
    expect(prisma.officeMap.findUnique).toHaveBeenCalledTimes(2);
  });

  it('invalidate(officeId) descarta o cache do escritório', async () => {
    storeVersion(1);
    await maps.getCurrent('office_1');
    maps.invalidate('office_1');
    await maps.getCurrent('office_1');

    expect(prisma.officeMap.findUnique).toHaveBeenCalledTimes(2);
  });

  it('o mapa em cache é congelado para ninguém alterá-lo por engano', async () => {
    storeVersion(1);
    const { map } = await maps.getCurrent('office_1');
    expect(Object.isFrozen(map)).toBe(true);
    expect(Object.isFrozen(map.floor)).toBe(true);
    expect(Object.isFrozen(map.spawn)).toBe(true);
  });

  it('escritório inexistente dá NOT_FOUND', async () => {
    prisma.office.findUnique.mockResolvedValue(null);
    const error = await rejection(maps.getCurrent('office_x'));
    expect(error.code).toBe('NOT_FOUND');
  });

  it('mapa salvo inválido dá INTERNAL (problema de dados, não do cliente)', async () => {
    storeVersion(1, { ...createDefaultOfficeMap(), spawn: { x: 0, y: 0 } });
    const error = await rejection(maps.getCurrent('office_1'));
    expect(error.code).toBe('INTERNAL');
    expect(error.getStatus()).toBe(500);
  });

  it('versão atual sem registro de mapa dá INTERNAL', async () => {
    prisma.office.findUnique.mockResolvedValue({ currentMapVersion: 7 });
    prisma.officeMap.findUnique.mockResolvedValue(null);
    const error = await rejection(maps.getCurrent('office_1'));
    expect(error.code).toBe('INTERNAL');
  });
});
