import { Logger } from '@nestjs/common';
import { createServer } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { testEnv } from '../../testing/test-env.js';
import { RedisService } from './redis.service.js';

/** Porta TCP local que acabou de ser liberada, então ninguém está ouvindo nela. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('porta indisponível');
  return address.port;
}

describe('RedisService (sem Redis)', () => {
  const services: RedisService[] = [];

  function create(redisUrl = 'redis://127.0.0.1:6379'): RedisService {
    const service = new RedisService(testEnv({ REDIS_URL: redisUrl }));
    services.push(service);
    return service;
  }

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    await Promise.all(services.splice(0).map((service) => service.onApplicationShutdown()));
    vi.restoreAllMocks();
  });

  it('não conecta ao ser criado (lazyConnect)', () => {
    expect(create().client.status).toBe('wait');
  });

  it('ping devolve true quando o Redis responde PONG', async () => {
    const service = create();
    vi.spyOn(service.client, 'ping').mockResolvedValue('PONG' as never);
    await expect(service.ping()).resolves.toBe(true);
  });

  it('ping devolve false em erro, sem lançar', async () => {
    const service = create();
    vi.spyOn(service.client, 'ping').mockRejectedValue(new Error('ECONNREFUSED') as never);
    await expect(service.ping()).resolves.toBe(false);
  });

  it('ping devolve false quando o Redis não responde a tempo', async () => {
    const service = create();
    vi.spyOn(service.client, 'ping').mockReturnValue(new Promise(() => undefined) as never);
    const started = Date.now();
    await expect(service.ping(100)).resolves.toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('ping espera cerca de 1 s por padrão', async () => {
    vi.useFakeTimers();
    try {
      const service = create();
      vi.spyOn(service.client, 'ping').mockReturnValue(new Promise(() => undefined) as never);
      let settled: boolean | undefined;
      void service.ping().then((value) => (settled = value));
      await vi.advanceTimersByTimeAsync(900);
      expect(settled).toBeUndefined();
      await vi.advanceTimersByTimeAsync(200);
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ping contra uma porta sem Redis devolve false', async () => {
    const service = create(`redis://127.0.0.1:${await closedPort()}`);
    await expect(service.ping(300)).resolves.toBe(false);
  });

  it('duplicate() cria outra conexão, fechada junto no shutdown', async () => {
    const service = create();
    const duplicate = service.duplicate();

    expect(duplicate).not.toBe(service.client);
    expect(duplicate.status).toBe('wait');

    await service.onApplicationShutdown();
    expect(service.client.status).toBe('end');
    expect(duplicate.status).toBe('end');
  });
});
