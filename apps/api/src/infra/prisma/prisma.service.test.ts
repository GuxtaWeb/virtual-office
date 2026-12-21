import { describe, expect, it } from 'vitest';
import { testEnv } from '../../testing/test-env.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService (sem Postgres)', () => {
  it('cria o cliente Prisma 7 com o adapter do pg sem conectar, e desconecta no shutdown', async () => {
    // Porta 1: se o construtor tentasse conectar, o teste falharia.
    const prisma = new PrismaService(
      testEnv({ DATABASE_URL: 'postgresql://vo:vo@127.0.0.1:1/nada' }),
    );
    expect(typeof prisma.$queryRaw).toBe('function');
    expect(typeof prisma.officeMember.findUnique).toBe('function');
    await expect(prisma.onApplicationShutdown()).resolves.toBeUndefined();
  });
});
