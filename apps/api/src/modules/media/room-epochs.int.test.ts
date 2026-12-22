import type { MediaRoom } from '@vo/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RedisService } from '../../infra/redis/redis.service.js';
import { loadIntegrationEnv } from '../../testing/integration-env.js';
import { RoomEpochs, roomEpochsKey } from './room-epochs.js';

// Redis real: a troca só vale se for atômica, e quem garante isso é o script Lua.
const OPEN: MediaRoom = { type: 'open' };
const AURORA: MediaRoom = { type: 'zone', zoneId: 'meeting-a' };
const BOREAL: MediaRoom = { type: 'zone', zoneId: 'meeting-b' };

describe('RoomEpochs contra o Redis real', () => {
  const office = `vo-epochs-${randomUUID().slice(0, 8)}`;
  let redis: RedisService;
  let epochs: RoomEpochs;

  beforeAll(() => {
    redis = new RedisService(loadIntegrationEnv());
    epochs = new RoomEpochs(redis);
  });

  beforeEach(async () => {
    await redis.client.del(roomEpochsKey(office));
  });

  afterAll(async () => {
    await redis?.client.del(roomEpochsKey(office));
    await redis?.onApplicationShutdown();
  });

  it('toda sala começa na época 0', async () => {
    await expect(epochs.current(office, OPEN)).resolves.toBe(0);
    await expect(epochs.current(office, AURORA)).resolves.toBe(0);
  });

  it('subir a época de uma sala não mexe nas outras', async () => {
    await expect(epochs.advance(office, AURORA, 0)).resolves.toBe(true);
    await expect(epochs.advance(office, AURORA, 1)).resolves.toBe(true);

    await expect(epochs.current(office, AURORA)).resolves.toBe(2);
    await expect(epochs.current(office, BOREAL)).resolves.toBe(0);
    await expect(epochs.current(office, OPEN)).resolves.toBe(0);
  });

  it('só sobe se ainda for a época que a guarda leu', async () => {
    await epochs.advance(office, OPEN, 0);

    await expect(epochs.advance(office, OPEN, 0)).resolves.toBe(false);
    await expect(epochs.advance(office, OPEN, 5)).resolves.toBe(false);
    await expect(epochs.current(office, OPEN)).resolves.toBe(1);
  });

  it('duas instâncias da API ao mesmo tempo sobem uma vez só', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => epochs.advance(office, AURORA, 0)),
    );

    expect(results.filter(Boolean)).toHaveLength(1);
    await expect(epochs.current(office, AURORA)).resolves.toBe(1);
  });

  it('não tem prazo: um nome abandonado nunca volta a valer', async () => {
    await epochs.advance(office, OPEN, 0);
    await expect(redis.client.ttl(roomEpochsKey(office))).resolves.toBe(-1);
  });
});
