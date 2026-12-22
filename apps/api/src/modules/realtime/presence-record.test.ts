import { DEFAULT_AVATAR, MEDIA_OFF, idleMove, type PlayerState } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { decodeRecord, encodeRecord, isExpired, type PresenceRecord } from './presence-record.js';

function player(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    userId: 'u1',
    displayName: 'Ana',
    avatar: DEFAULT_AVATAR,
    role: 'MEMBER',
    move: idleMove({ x: 3, y: 4 }, 1_000),
    connected: true,
    media: MEDIA_OFF,
    ...overrides,
  };
}

describe('encodeRecord / decodeRecord', () => {
  it('ida e volta sem perder nada', () => {
    const record: PresenceRecord = { player: player(), socketId: 's1', disconnectedAt: null };
    expect(decodeRecord(encodeRecord(record))).toEqual(record);
    const offline: PresenceRecord = { player: player(), socketId: 's1', disconnectedAt: 5_000 };
    expect(decodeRecord(encodeRecord(offline))).toEqual(offline);
  });

  it('valor corrompido ou com outro formato vira null (e não lança)', () => {
    expect(decodeRecord('não é json')).toBeNull();
    expect(decodeRecord('null')).toBeNull();
    expect(decodeRecord(JSON.stringify({ userId: 'u1' }))).toBeNull();
    expect(decodeRecord(JSON.stringify({ player: { userId: 1 }, socketId: null }))).toBeNull();
  });
});

describe('isExpired', () => {
  const record = (disconnectedAt: number | null): PresenceRecord => ({
    player: player(),
    socketId: 's1',
    disconnectedAt,
  });

  it('conectado nunca expira', () => {
    expect(isExpired(record(null), Number.MAX_SAFE_INTEGER, 30_000)).toBe(false);
  });

  it('desconectado expira quando a tolerância acaba', () => {
    expect(isExpired(record(1_000), 30_999, 30_000)).toBe(false);
    expect(isExpired(record(1_000), 31_000, 30_000)).toBe(true);
  });
});
