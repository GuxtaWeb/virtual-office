import { createDefaultOfficeMap, idleMove, type OfficeMapData } from '@vo/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { realtimeKeys } from './realtime.constants.js';
import { ZoneLockService } from './zone-lock.service.js';

const OFFICE = 'office-1';
const T0 = 1_000_000;
const map = createDefaultOfficeMap();
const key = realtimeKeys.zoneLocks(OFFICE);

/** Jogador parado num tile (só o `move` importa para a ocupação). */
const at = (x: number, y: number) => ({ move: idleMove({ x, y }, T0) });

let store: MemoryRealtimeStore;
let locks: ZoneLockService;

beforeEach(() => {
  store = new MemoryRealtimeStore();
  locks = new ZoneLockService(store);
});

describe('ZoneLockService: trancar e destrancar', () => {
  it('grava zoneId → userId em zonelock:{officeId} e lista as trancas', async () => {
    expect(await locks.list(OFFICE)).toEqual(new Map());
    expect(await locks.lock(OFFICE, 'meeting-a', 'ana')).toBe(true);
    expect(await locks.lock(OFFICE, 'meeting-b', 'bruno')).toBe(true);

    expect(await store.hget(key, 'meeting-a')).toBe('ana');
    expect(await locks.list(OFFICE)).toEqual(
      new Map([
        ['meeting-a', 'ana'],
        ['meeting-b', 'bruno'],
      ]),
    );
  });

  it('trancar de novo só muda algo se quem tranca é outra pessoa', async () => {
    await locks.lock(OFFICE, 'meeting-a', 'ana');
    expect(await locks.lock(OFFICE, 'meeting-a', 'ana')).toBe(false);
    expect(await locks.lock(OFFICE, 'meeting-a', 'carla')).toBe(true);
    expect(await store.hget(key, 'meeting-a')).toBe('carla');
  });

  it('destrancar devolve se a sala estava trancada', async () => {
    await locks.lock(OFFICE, 'meeting-a', 'ana');
    expect(await locks.unlock(OFFICE, 'meeting-a')).toBe(true);
    expect(await locks.unlock(OFFICE, 'meeting-a')).toBe(false);
    expect(await locks.list(OFFICE)).toEqual(new Map());
  });
});

describe('ZoneLockService.releaseEmpty', () => {
  it('solta a tranca das salas sem ninguém dentro e mantém as ocupadas', async () => {
    await locks.lock(OFFICE, 'meeting-a', 'ana');
    await locks.lock(OFFICE, 'meeting-b', 'bruno');
    const current = await locks.list(OFFICE);

    // Ana dentro da Sala Aurora; Bruno na porta da Sala Boreal (fora de qualquer zona).
    const result = await locks.releaseEmpty(OFFICE, current, map, [at(25, 2), at(23, 11)], T0);

    expect(result).toEqual({ released: ['meeting-b'], locked: ['meeting-a'] });
    expect(await locks.list(OFFICE)).toEqual(new Map([['meeting-a', 'ana']]));
  });

  it('solta a tranca de zona que sumiu do mapa ou deixou de ser privada', async () => {
    const edited: OfficeMapData = {
      ...map,
      zones: map.zones
        .filter((zone) => zone.id !== 'meeting-b')
        .map((zone) => (zone.id === 'meeting-a' ? { ...zone, kind: 'OPEN' as const } : zone)),
    };
    await locks.lock(OFFICE, 'meeting-a', 'ana');
    await locks.lock(OFFICE, 'meeting-b', 'bruno');

    const result = await locks.releaseEmpty(
      OFFICE,
      await locks.list(OFFICE),
      edited,
      [at(25, 2), at(25, 9)],
      T0,
    );
    expect(result.released.sort()).toEqual(['meeting-a', 'meeting-b']);
    expect(result.locked).toEqual([]);
  });

  it('não derruba a tranca que alguém renovou depois da leitura', async () => {
    await locks.lock(OFFICE, 'meeting-a', 'ana');
    const stale = await locks.list(OFFICE);
    // Entre a leitura e a liberação, Carla entrou e trancou de novo.
    await locks.lock(OFFICE, 'meeting-a', 'carla');

    const result = await locks.releaseEmpty(OFFICE, stale, map, [], T0);
    expect(result).toEqual({ released: [], locked: ['meeting-a'] });
    expect(await store.hget(key, 'meeting-a')).toBe('carla');
  });

  it('sem trancas, não faz nada', async () => {
    expect(await locks.releaseEmpty(OFFICE, new Map(), map, [at(25, 2)], T0)).toEqual({
      released: [],
      locked: [],
    });
  });
});
