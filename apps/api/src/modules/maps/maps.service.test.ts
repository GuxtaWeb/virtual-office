import { Test } from '@nestjs/testing';
import { createDefaultOfficeMap, type OfficeRole } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeAccessService } from '../../common/access/office-access.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { OfficeMapService } from '../../common/maps/office-map.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { MapsService } from './maps.service.js';

const map = createDefaultOfficeMap();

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

describe('MapsService (Prisma mockado)', () => {
  /** O que aconteceu, em ordem. */
  let log: string[];
  let role: OfficeRole | null;
  let currentMapVersion: number;
  /** Versão no instante do `updateMany`, quando outro salvamento passa na frente. */
  let versionAtUpdate: number | null;
  let maps: MapsService;

  const tx = {
    office: { updateMany: vi.fn() },
    officeMap: { create: vi.fn() },
  };

  beforeEach(async () => {
    log = [];
    role = 'OWNER';
    currentMapVersion = 4;
    versionAtUpdate = null;
    tx.office.updateMany.mockReset().mockImplementation(({ where }) => {
      const matches = where.currentMapVersion === (versionAtUpdate ?? currentMapVersion);
      log.push('update');
      return Promise.resolve({ count: matches ? 1 : 0 });
    });
    tx.officeMap.create.mockReset().mockImplementation(() => {
      log.push('create');
      return Promise.resolve({});
    });
    const prisma = {
      officeMember: { findUnique: vi.fn(() => Promise.resolve(role ? { role } : null)) },
      office: { findUnique: vi.fn(() => Promise.resolve({ currentMapVersion })) },
      $transaction: vi.fn(async (run: (client: typeof tx) => Promise<unknown>) => {
        const result = await run(tx);
        log.push('commit');
        return result;
      }),
    };
    const events = {
      emit: vi.fn((name: string, payload: unknown) => {
        log.push(`${name} ${JSON.stringify(payload)}`);
        return Promise.resolve();
      }),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        MapsService,
        OfficeAccessService,
        { provide: PrismaService, useValue: prisma },
        { provide: OfficeMapService, useValue: { invalidate: () => log.push('invalidate') } },
        { provide: DomainEvents, useValue: events },
      ],
    }).compile();
    maps = moduleRef.get(MapsService);
  });

  it('grava as duas coisas na transação, invalida o cache e só então publica', async () => {
    await expect(maps.save('office_1', 'user_1', { baseVersion: 4, map })).resolves.toEqual({
      mapVersion: 5,
    });
    expect(log).toEqual([
      'update',
      'create',
      'commit',
      'invalidate',
      'office.map-updated {"officeId":"office_1","mapVersion":5}',
    ]);
    expect(tx.office.updateMany).toHaveBeenCalledWith({
      where: { id: 'office_1', currentMapVersion: 4 },
      data: { currentMapVersion: 5 },
    });
    expect(tx.officeMap.create).toHaveBeenCalledWith({
      data: { officeId: 'office_1', version: 5, data: map, createdById: 'user_1' },
    });
  });

  it('outro salvamento passa na frente entre a leitura e a gravação → 409, sem publicar', async () => {
    versionAtUpdate = 5;
    const error = await rejection(maps.save('office_1', 'user_1', { baseVersion: 4, map }));
    expect(error.code).toBe('CONFLICT');
    expect(log).toEqual(['update']);
  });

  it.each([
    ['MEMBER', 'FORBIDDEN'],
    [null, 'NOT_FOUND'],
  ] as const)('papel %s → %s, sem tocar no mapa', async (who, code) => {
    role = who;
    const error = await rejection(maps.save('office_1', 'user_1', { baseVersion: 4, map }));
    expect(error.code).toBe(code);
    expect(log).toEqual([]);
  });
});
