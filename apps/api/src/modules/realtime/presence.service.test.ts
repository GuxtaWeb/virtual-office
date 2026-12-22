import { Logger } from '@nestjs/common';
import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  createDefaultOfficeMap,
  idleMove,
  type MoveState,
  type PlayerState,
} from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeMapService } from '../../common/maps/office-map.service.js';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { encodeRecord, type PresenceRecord } from './presence-record.js';
import { KEEP, PresenceService } from './presence.service.js';
import { DEFAULT_REALTIME_OPTIONS, realtimeKeys } from './realtime.constants.js';
import type { CasResult } from './realtime-store.js';

const OFFICE = 'office-1';
const map = createDefaultOfficeMap();
const maps = { getCurrent: async () => ({ version: 1, map }) } as unknown as OfficeMapService;

function player(userId: string, move: MoveState = idleMove(map.spawn, 0)): PlayerState {
  return {
    userId,
    displayName: userId,
    avatar: DEFAULT_AVATAR,
    role: 'MEMBER',
    move,
    connected: true,
    media: MEDIA_OFF,
  };
}

function record(userId: string, overrides: Partial<PresenceRecord> = {}): PresenceRecord {
  return { player: player(userId), socketId: `sock-${userId}`, disconnectedAt: null, ...overrides };
}

let store: MemoryRealtimeStore;
let presence: PresenceService;

async function put(rec: PresenceRecord): Promise<void> {
  await store.hset(realtimeKeys.presence(OFFICE), rec.player.userId, encodeRecord(rec));
}

beforeEach(() => {
  store = new MemoryRealtimeStore();
  presence = new PresenceService(store, maps, { ...DEFAULT_REALTIME_OPTIONS, graceMs: 30_000 });
});

describe('PresenceService como PresenceReader', () => {
  it('getPlayer e listPlayers devolvem só o PlayerState de quem está presente', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await put(record('ana'));
    await put(record('bruno', { disconnectedAt: Date.now() - 1_000 }));
    await put(record('caio', { disconnectedAt: Date.now() - 31_000 }));
    await store.hset(realtimeKeys.presence(OFFICE), 'lixo', '{corrompido');

    expect(await presence.getPlayer(OFFICE, 'ana')).toEqual(player('ana'));
    expect(await presence.getPlayer(OFFICE, 'bruno')).toEqual(player('bruno'));
    expect(await presence.getPlayer(OFFICE, 'caio')).toBeNull();
    expect(await presence.getPlayer(OFFICE, 'lixo')).toBeNull();
    expect(await presence.getPlayer('outro-office', 'ana')).toBeNull();

    const listed = await presence.listPlayers(OFFICE);
    expect(listed.map((p) => p.userId).sort()).toEqual(['ana', 'bruno']);
    expect(listed[0]).not.toHaveProperty('socketId');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('lixo'));
    warn.mockRestore();
  });

  it('getCurrentZoneId segue o avatar andando: porta (sem zona) → dentro da Sala Aurora', async () => {
    const T = 100_000;
    const entering: MoveState = {
      from: { x: 23, y: 4 },
      path: [
        { x: 24, y: 4 },
        { x: 25, y: 4 },
      ],
      startedAt: T,
      direction: 'SE',
    };
    await put({ player: player('ana', entering), socketId: 's', disconnectedAt: null });

    expect(await presence.getCurrentZoneId(OFFICE, 'ana', T)).toBeNull();
    expect(await presence.getCurrentZoneId(OFFICE, 'ana', T + 250)).toBe('meeting-a');
    expect(await presence.getCurrentZoneId(OFFICE, 'ninguem', T)).toBeNull();
  });

  it('sem instante explícito, usa o relógio injetado (REALTIME_CLOCK)', async () => {
    // Uma hora à frente do relógio real: sem o relógio injetado, nada abaixo bate.
    const T = Date.now() + 3_600_000;
    const clocked = new PresenceService(store, maps, DEFAULT_REALTIME_OPTIONS, { now: () => T });
    const walking: MoveState = {
      from: { x: 22, y: 4 },
      path: [
        { x: 23, y: 4 },
        { x: 24, y: 4 },
      ],
      startedAt: T - 500,
      direction: 'SE',
    };
    await put({ player: player('ana', walking), socketId: 's', disconnectedAt: null });
    await put(record('bruno', { disconnectedAt: T - 29_000 }));
    await put(record('caio', { disconnectedAt: T - 30_000 }));

    // Em T a Ana já chegou a (24,4), dentro da Sala Aurora.
    expect(await clocked.getCurrentZoneId(OFFICE, 'ana')).toBe('meeting-a');
    expect(await clocked.listUsersInZone(OFFICE, 'meeting-a')).toEqual(['ana']);
    // A tolerância de 30 s conta a partir do relógio injetado.
    expect(await clocked.getPlayer(OFFICE, 'bruno')).not.toBeNull();
    expect(await clocked.getPlayer(OFFICE, 'caio')).toBeNull();
    expect((await clocked.listPlayers(OFFICE)).map((p) => p.userId).sort()).toEqual([
      'ana',
      'bruno',
    ]);
  });

  it('listUsersInZone lista quem está na zona no instante pedido', async () => {
    await put(record('ana', { player: player('ana', idleMove({ x: 26, y: 2 }, 0)) }));
    await put(record('bruno', { player: player('bruno', idleMove({ x: 27, y: 20 }, 0)) }));
    await put(record('caio', { player: player('caio', idleMove({ x: 28, y: 5 }, 0)) }));

    expect((await presence.listUsersInZone(OFFICE, 'meeting-a', 1)).sort()).toEqual([
      'ana',
      'caio',
    ]);
    expect(await presence.listUsersInZone(OFFICE, 'reception', 1)).toEqual(['bruno']);
    expect(await presence.listUsersInZone(OFFICE, 'lounge', 1)).toEqual([]);
  });
});

describe('PresenceService.update', () => {
  it('cria, atualiza e apaga, dizendo o antes e o depois', async () => {
    const created = await presence.update(OFFICE, 'ana', () => record('ana'));
    expect(created).toMatchObject({ outcome: 'updated', previous: null, next: record('ana') });

    const moved = await presence.update(OFFICE, 'ana', (current) => ({
      ...current!,
      player: { ...current!.player, displayName: 'Ana Maria' },
    }));
    expect(moved.previous?.player.displayName).toBe('ana');
    expect(moved.next?.player.displayName).toBe('Ana Maria');
    expect((await presence.getRecord(OFFICE, 'ana'))?.player.displayName).toBe('Ana Maria');

    const removed = await presence.update(OFFICE, 'ana', () => null);
    expect(removed).toMatchObject({ outcome: 'updated', next: null });
    expect(await presence.getRecord(OFFICE, 'ana')).toBeNull();
  });

  it('KEEP não grava nada', async () => {
    await put(record('ana'));
    const result = await presence.update(OFFICE, 'ana', () => KEEP);
    expect(result).toEqual({ outcome: 'unchanged', previous: record('ana'), next: record('ana') });
  });

  it('um erro lançado pela função sai do update sem gravar', async () => {
    await expect(
      presence.update(OFFICE, 'ana', () => {
        throw new Error('não pode');
      }),
    ).rejects.toThrow('não pode');
    expect(await presence.getRecord(OFFICE, 'ana')).toBeNull();
  });

  it('com maxPlayers, recusa criar presença nova num escritório cheio', async () => {
    await put(record('ana'));
    await put(record('bruno'));
    const full = await presence.update(OFFICE, 'caio', () => record('caio'), { maxPlayers: 2 });
    expect(full.outcome).toBe('full');
    expect(await presence.getRecord(OFFICE, 'caio')).toBeNull();
    // Quem já está presente continua podendo atualizar.
    const again = await presence.update(OFFICE, 'ana', (r) => r, { maxPlayers: 2 });
    expect(again.outcome).toBe('updated');
  });

  it('se outra instância gravou no meio, refaz a conta em cima do valor novo', async () => {
    await put(record('ana'));
    let raced = false;
    const racing = new (class extends MemoryRealtimeStore {
      override async hcas(
        key: string,
        field: string,
        expected: string | null,
        next: string | null,
        maxFields?: number,
      ): Promise<CasResult> {
        if (!raced) {
          raced = true;
          // Outra instância troca o socket dono antes da nossa gravação.
          await this.hset(key, field, encodeRecord(record('ana', { socketId: 'outro' })));
        }
        return super.hcas(key, field, expected, next, maxFields);
      }
    })();
    await racing.hset(realtimeKeys.presence(OFFICE), 'ana', encodeRecord(record('ana')));
    const service = new PresenceService(racing, maps, DEFAULT_REALTIME_OPTIONS);

    const seen: (string | null)[] = [];
    const result = await service.update(OFFICE, 'ana', (current) => {
      seen.push(current?.socketId ?? null);
      return current && { ...current, disconnectedAt: 123 };
    });

    expect(seen).toEqual(['sock-ana', 'outro']);
    expect(result.next).toEqual(record('ana', { socketId: 'outro', disconnectedAt: 123 }));
  });
});
