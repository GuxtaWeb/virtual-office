import { Logger } from '@nestjs/common';
import { generateToken } from '@vo/shared/server';
import type { InviteDto, OfficeDto } from '@vo/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminTestApp, type TestPerson } from '../admin/testing.js';

const HOUR = 3_600_000;

describe('Convites contra o Postgres real', () => {
  let t: AdminTestApp;
  let owner: TestPerson;
  let admin: TestPerson;
  let member: TestPerson;
  let guest: TestPerson;
  let rival: TestPerson;
  let officeId: string;

  beforeAll(async () => {
    t = await AdminTestApp.start();
    owner = await t.person('Olga <b>Dona</b>');
    admin = await t.person('Adão Admin');
    member = await t.person('Mia Membro');
    guest = await t.person('Gil Convidado');
    rival = await t.person('Rita Rival');
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    officeId = await t.office('Escritório da Olga', [
      [owner, 'OWNER'],
      [admin, 'ADMIN'],
      [member, 'MEMBER'],
    ]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const invitesPath = () => `/offices/${officeId}/invites`;

  async function createInvite(body: object = {}): Promise<InviteDto> {
    return (await t.call(owner, 'post', invitesPath(), body).expect(201)).body as InviteDto;
  }

  const accept = (person: TestPerson | null, token: string) =>
    t.call(person, 'post', `/invites/${token}/accept`);

  const usesOf = async (id: string) =>
    (await t.prisma.invite.findUniqueOrThrow({ where: { id } })).uses;

  /** Só a data anda; os temporizadores do driver do Postgres continuam de verdade. */
  function travel(ms: number) {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + ms });
  }

  describe('criar, listar e revogar', () => {
    it('corpo {} usa os padrões: 7 dias e 10 usos, com um token de 32 bytes', async () => {
      const before = Date.now();
      const invite = await createInvite();

      expect(invite).toEqual({
        id: expect.any(String),
        token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        expiresAt: expect.any(String),
        maxUses: 10,
        uses: 0,
        revoked: false,
        createdAt: expect.any(String),
      });
      const lifetime = Date.parse(invite.expiresAt) - before;
      expect(lifetime).toBeGreaterThanOrEqual(168 * HOUR);
      expect(lifetime).toBeLessThan(168 * HOUR + 10_000);
    });

    it('ADMIN também cria, lista (mais novos primeiro) e revoga', async () => {
      const first = await createInvite({ expiresInHours: 24, maxUses: 1 });
      const second = (await t.call(admin, 'post', invitesPath(), { maxUses: 100 }).expect(201))
        .body as InviteDto;
      expect(second.token).not.toBe(first.token);

      const list = await t.call(admin, 'get', invitesPath()).expect(200);
      expect(list.body).toEqual([second, first]);
      expect(list.headers['cache-control']).toContain('no-store');

      await t.call(admin, 'delete', `${invitesPath()}/${first.id}`).expect(204);
      const after = await t.call(owner, 'get', invitesPath()).expect(200);
      expect(after.body).toEqual([second, { ...first, revoked: true }]);
    });

    it('revogar de novo dá 204 e guarda a primeira data', async () => {
      const invite = await createInvite();
      const revoke = () => t.call(owner, 'delete', `${invitesPath()}/${invite.id}`).expect(204);
      await revoke();
      const { revokedAt } = await t.prisma.invite.findUniqueOrThrow({ where: { id: invite.id } });
      await revoke();
      expect(
        (await t.prisma.invite.findUniqueOrThrow({ where: { id: invite.id } })).revokedAt,
      ).toEqual(revokedAt);
    });

    it('MEMBER → 403, de fora → 404 e sem login → 401, em todas; o token não vaza', async () => {
      const invite = await createInvite();
      for (const [who, status] of [
        [member, 403],
        [guest, 404],
        [null, 401],
      ] as const) {
        for (const res of [
          await t.call(who, 'post', invitesPath(), {}),
          await t.call(who, 'get', invitesPath()),
          await t.call(who, 'delete', `${invitesPath()}/${invite.id}`),
        ]) {
          expect(res.status).toBe(status);
          expect(JSON.stringify(res.body)).not.toContain(invite.token);
        }
      }
      const rows = await t.prisma.invite.findMany({ where: { officeId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.revokedAt).toBeNull();
    });

    it('não revoga o convite de outro escritório (404)', async () => {
      const invite = await createInvite();
      const other = await t.office('Outro', [[guest, 'OWNER']]);
      await t.call(guest, 'delete', `/offices/${other}/invites/${invite.id}`).expect(404);
      expect(
        (await t.prisma.invite.findUniqueOrThrow({ where: { id: invite.id } })).revokedAt,
      ).toBeNull();
    });

    it.each([{ expiresInHours: 0 }, { expiresInHours: 721 }, { maxUses: 0 }, { maxUses: 101 }])(
      'fora dos limites %o → 400',
      async (body) => {
        await t.call(owner, 'post', invitesPath(), body).expect(400);
      },
    );
  });

  describe('GET /invites/:token (pública)', () => {
    it('mostra só o escritório, quem convidou, o prazo e se vale', async () => {
      const invite = await createInvite();
      const res = await t.call(null, 'get', `/invites/${invite.token}`).expect(200);
      expect(res.body).toEqual({
        officeName: 'Escritório da Olga',
        invitedBy: 'Olga <b>Dona</b>',
        expiresAt: invite.expiresAt,
        valid: true,
      });
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('deixa de valer quando é revogado, quando vence e quando esgota', async () => {
      const isValid = async (token: string) =>
        (await t.call(null, 'get', `/invites/${token}`).expect(200)).body.valid as boolean;

      const revoked = await createInvite();
      await t.call(owner, 'delete', `${invitesPath()}/${revoked.id}`).expect(204);
      expect(await isValid(revoked.token)).toBe(false);

      const used = await createInvite({ maxUses: 1 });
      await accept(guest, used.token).expect(200);
      expect(await isValid(used.token)).toBe(false);

      const expiring = await createInvite({ expiresInHours: 1 });
      travel(HOUR - 5_000);
      expect(await isValid(expiring.token)).toBe(true);
      travel(10_000);
      expect(await isValid(expiring.token)).toBe(false);
    });

    it.each(['nao-existe', '%00', encodeURIComponent("' OR 1=1 --"), generateToken()])(
      'token %s → 404',
      async (token) => {
        const res = await t.call(null, 'get', `/invites/${token}`).expect(404);
        expect(res.body).toMatchObject({ code: 'NOT_FOUND', message: 'Convite não encontrado.' });
      },
    );
  });

  describe('POST /invites/:token/accept', () => {
    it('torna a pessoa MEMBER, conta um uso e devolve o OfficeDto', async () => {
      const invite = await createInvite();
      const res = await accept(guest, invite.token).expect(200);
      expect(res.body).toEqual({
        id: officeId,
        name: 'Escritório da Olga',
        role: 'MEMBER',
        memberCount: 4,
        createdAt: expect.any(String),
      } satisfies OfficeDto);
      expect(await t.roleOf(officeId, guest)).toBe('MEMBER');
      expect(await usesOf(invite.id)).toBe(1);
    });

    it('sem login → 401; token que não existe → 404', async () => {
      const invite = await createInvite();
      await accept(null, invite.token).expect(401);
      const missing = await accept(guest, generateToken()).expect(404);
      expect(missing.body).toMatchObject({ code: 'NOT_FOUND' });
      expect(await usesOf(invite.id)).toBe(0);
    });

    it('duas pessoas na última vaga ao mesmo tempo: uma entra, a outra recebe 410', async () => {
      // Várias rodadas: uma corrida só poderia passar por sorte.
      for (let round = 0; round < 10; round++) {
        const invite = await createInvite({ maxUses: 1 });
        const results = await Promise.all([
          accept(guest, invite.token),
          accept(rival, invite.token),
        ]);

        expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
        expect(results.find((r) => r.status === 410)!.body).toEqual({
          statusCode: 410,
          code: 'INVITE_INVALID',
          message: 'Este convite já foi usado por todas as pessoas que podiam entrar com ele.',
        });
        expect(await usesOf(invite.id)).toBe(1);
        const joined = await t.prisma.officeMember.deleteMany({
          where: { officeId, userId: { in: [guest.id, rival.id] } },
        });
        expect(joined.count).toBe(1);
      }
    });

    it.each([1, 10])(
      'a mesma pessoa clicando várias vezes num convite de %i usos: um uso só, sem erro',
      async (maxUses) => {
        for (let round = 0; round < 5; round++) {
          const invite = await createInvite({ maxUses });
          const results = await Promise.all(
            Array.from({ length: 5 }, () => accept(guest, invite.token)),
          );
          expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
          expect(await usesOf(invite.id)).toBe(1);
          await t.prisma.officeMember.deleteMany({ where: { officeId, userId: guest.id } });
        }
      },
    );

    it('dois convites do mesmo escritório ao mesmo tempo: a pessoa entra uma vez e gasta um só', async () => {
      const [a, b] = [await createInvite(), await createInvite()];
      const results = await Promise.all([accept(guest, a.token), accept(guest, b.token)]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect((await usesOf(a.id)) + (await usesOf(b.id))).toBe(1);
    });

    it('quem já é membro recebe o papel que tem, sem gastar vaga, mesmo com o convite morto', async () => {
      const invite = await createInvite({ maxUses: 1, expiresInHours: 1 });
      const expectRoles = async () => {
        for (const [person, role] of [
          [owner, 'OWNER'],
          [admin, 'ADMIN'],
          [member, 'MEMBER'],
        ] as const) {
          const res = await accept(person, invite.token).expect(200);
          expect(res.body).toMatchObject({ id: officeId, role, memberCount: 3 });
          expect(await t.roleOf(officeId, person)).toBe(role);
        }
        expect(await usesOf(invite.id)).toBe(0);
      };
      await expectRoles();
      await t.call(owner, 'delete', `${invitesPath()}/${invite.id}`).expect(204);
      await expectRoles();
      travel(2 * HOUR);
      await expectRoles();
    });

    it('vencido e revogado → 410, cada um com o seu motivo, sem contar uso', async () => {
      const expired = await createInvite({ expiresInHours: 1 });
      const revoked = await createInvite({ expiresInHours: 720 });
      await t.call(owner, 'delete', `${invitesPath()}/${revoked.id}`).expect(204);
      travel(HOUR + 1_000);

      const late = await accept(guest, expired.token).expect(410);
      expect(late.body).toMatchObject({
        code: 'INVITE_INVALID',
        message: 'Este convite venceu.',
      });
      const cancelled = await accept(guest, revoked.token).expect(410);
      expect(cancelled.body).toMatchObject({
        code: 'INVITE_INVALID',
        message: 'Este convite foi cancelado.',
      });
      expect(await t.roleOf(officeId, guest)).toBeNull();
      expect((await usesOf(expired.id)) + (await usesOf(revoked.id))).toBe(0);
    });

    it('removido do escritório, volta só com um convite que ainda vale, como MEMBER', async () => {
      const invite = await createInvite({ maxUses: 1 });
      await accept(guest, invite.token).expect(200);
      await t.call(owner, 'delete', `/offices/${officeId}/members/${guest.id}`).expect(204);
      await accept(guest, invite.token).expect(410);
      const another = await createInvite();
      const res = await accept(guest, another.token).expect(200);
      expect(res.body).toMatchObject({ role: 'MEMBER' });
    });
  });

  it('um erro inesperado não deixa o token no log', async () => {
    const token = generateToken();
    const logged: unknown[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(...args);
    });
    vi.spyOn(t.prisma.invite, 'findUnique').mockRejectedValue(
      new Error(`banco fora do ar ao ler ${token}`),
    );

    const res = await t.call(null, 'get', `/invites/${token}`).expect(500);

    expect(res.body).toMatchObject({ code: 'INTERNAL' });
    expect(logged.join('\n')).toContain('banco fora do ar');
    expect(logged.join('\n')).not.toContain(token);
  });
});
