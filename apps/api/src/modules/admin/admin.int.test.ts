import { DEFAULT_AVATAR, type OfficeRole } from '@vo/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminTestApp, type TestPerson } from './testing.js';

const OFFICE_NOT_FOUND = {
  statusCode: 404,
  code: 'NOT_FOUND',
  message: 'Escritório não encontrado.',
};

describe('Administração do escritório contra o Postgres real', () => {
  let t: AdminTestApp;
  let owner: TestPerson;
  let admin: TestPerson;
  let otherAdmin: TestPerson;
  let member: TestPerson;
  let otherMember: TestPerson;
  let stranger: TestPerson;
  let officeId: string;

  beforeAll(async () => {
    t = await AdminTestApp.start();
    owner = await t.person('Olga Dona');
    admin = await t.person('Adão Admin');
    otherAdmin = await t.person('Alba Admin');
    member = await t.person('Mia Membro');
    otherMember = await t.person('Mário Membro');
    stranger = await t.person('Estela Estranha');
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    // A ordem de entrada é diferente da ordem dos papéis, para provar a ordenação da lista.
    officeId = await t.office('Escritório da Olga', [
      [owner, 'OWNER'],
      [member, 'MEMBER'],
      [admin, 'ADMIN'],
      [otherMember, 'MEMBER'],
      [otherAdmin, 'ADMIN'],
    ]);
    t.events.length = 0;
  });

  const person = (who: string): TestPerson =>
    ({ owner, admin, otherAdmin, member, otherMember, stranger })[who]!;

  describe('GET /offices/:id/members', () => {
    it.each(['owner', 'admin', 'member'])('%s vê todos, por papel e por entrada', async (who) => {
      const res = await t.call(person(who), 'get', `/offices/${officeId}/members`).expect(200);

      const row = (p: TestPerson, role: OfficeRole) => ({
        userId: p.id,
        displayName: p.displayName,
        avatar: DEFAULT_AVATAR,
        role,
        joinedAt: expect.stringMatching(/^\d{4}-.*Z$/),
      });
      // `toEqual` garante também que o e-mail não vai junto.
      expect(res.body).toEqual([
        row(owner, 'OWNER'),
        row(admin, 'ADMIN'),
        row(otherAdmin, 'ADMIN'),
        row(member, 'MEMBER'),
        row(otherMember, 'MEMBER'),
      ]);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    it('quem não é membro recebe o mesmo 404 de um escritório que não existe', async () => {
      for (const id of [officeId, 'nao-existe']) {
        const res = await t.call(stranger, 'get', `/offices/${id}/members`).expect(404);
        expect(res.body).toEqual(OFFICE_NOT_FOUND);
      }
    });
  });

  describe('PATCH /offices/:id/members/:userId', () => {
    const patch = (actor: string, target: string, role: string) =>
      t.call(person(actor), 'patch', `/offices/${officeId}/members/${person(target).id}`, { role });

    it.each([
      ['owner', 'member', 'ADMIN'],
      ['owner', 'admin', 'MEMBER'],
    ] as const)('%s muda %s para %s e avisa', async (actor, target, role) => {
      const res = await patch(actor, target, role).expect(200);

      expect(res.body).toMatchObject({ userId: person(target).id, role });
      expect(res.body).not.toHaveProperty('email');
      expect(await t.roleOf(officeId, person(target))).toBe(role);
      expect(t.events).toEqual([
        { name: 'office.member-updated', payload: { officeId, userId: person(target).id, role } },
      ]);
    });

    it.each([
      ['owner', 'owner', 'MEMBER', 'OWNER'],
      ['admin', 'owner', 'MEMBER', 'OWNER'],
      ['admin', 'admin', 'MEMBER', 'ADMIN'],
      ['admin', 'otherAdmin', 'MEMBER', 'ADMIN'],
      ['admin', 'member', 'ADMIN', 'MEMBER'],
      ['member', 'owner', 'MEMBER', 'OWNER'],
      ['member', 'admin', 'MEMBER', 'ADMIN'],
      ['member', 'member', 'ADMIN', 'MEMBER'],
      ['member', 'otherMember', 'ADMIN', 'MEMBER'],
    ] as const)('%s não muda %s para %s (403)', async (actor, target, role, stays) => {
      const res = await patch(actor, target, role).expect(403);

      expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
      expect(await t.roleOf(officeId, person(target))).toBe(stays);
      expect(t.events).toEqual([]);
    });

    it('papel igual ao atual responde 200 e não avisa ninguém', async () => {
      const res = await patch('owner', 'admin', 'ADMIN').expect(200);
      expect(res.body).toMatchObject({ userId: admin.id, role: 'ADMIN' });
      expect(t.events).toEqual([]);
    });

    it('dois pedidos iguais ao mesmo tempo: os dois dão certo e só um avisa', async () => {
      const results = await Promise.all(
        Array.from({ length: 4 }, () => patch('owner', 'member', 'ADMIN')),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      expect(t.events).toHaveLength(1);
    });

    it('OWNER não é um papel que se dê (400)', async () => {
      const res = await patch('owner', 'member', 'OWNER').expect(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(await t.roleOf(officeId, member)).toBe('MEMBER');
    });

    it('alvo que não é membro → 404; quem pede não é membro → 404 do escritório', async () => {
      const missing = await patch('owner', 'stranger', 'ADMIN').expect(404);
      expect(missing.body).toMatchObject({ code: 'NOT_FOUND' });
      const outside = await patch('stranger', 'member', 'ADMIN').expect(404);
      expect(outside.body).toEqual(OFFICE_NOT_FOUND);
      expect(t.events).toEqual([]);
    });

    it('o dono de outro escritório não manda neste', async () => {
      await t.office('Escritório da Estela', [[stranger, 'OWNER']]);
      await patch('stranger', 'member', 'ADMIN').expect(404);
      expect(await t.roleOf(officeId, member)).toBe('MEMBER');
    });
  });

  describe('DELETE /offices/:id/members/:userId', () => {
    const remove = (actor: string, target: string) =>
      t.call(person(actor), 'delete', `/offices/${officeId}/members/${person(target).id}`);

    it.each([
      ['owner', 'admin'],
      ['owner', 'member'],
      ['admin', 'member'],
      // Sair: o próprio membro.
      ['admin', 'admin'],
      ['member', 'member'],
    ] as const)('%s tira %s (204) e avisa', async (actor, target) => {
      await remove(actor, target).expect(204);

      expect(await t.roleOf(officeId, person(target))).toBeNull();
      expect(await t.prisma.officeMember.count({ where: { officeId } })).toBe(4);
      expect(t.events).toEqual([
        { name: 'office.member-removed', payload: { officeId, userId: person(target).id } },
      ]);
    });

    it.each([
      ['owner', 'owner', 'OWNER'],
      ['admin', 'owner', 'OWNER'],
      ['admin', 'otherAdmin', 'ADMIN'],
      ['member', 'owner', 'OWNER'],
      ['member', 'admin', 'ADMIN'],
      ['member', 'otherMember', 'MEMBER'],
    ] as const)('%s não tira %s (403)', async (actor, target, stays) => {
      const res = await remove(actor, target).expect(403);

      expect(res.body).toMatchObject({ code: 'FORBIDDEN' });
      expect(await t.roleOf(officeId, person(target))).toBe(stays);
      expect(t.events).toEqual([]);
    });

    it('quem já saiu → 404; de fora → 404 do escritório; nada é publicado', async () => {
      await remove('owner', 'stranger').expect(404);
      expect((await remove('stranger', 'member').expect(404)).body).toEqual(OFFICE_NOT_FOUND);
      expect(t.events).toEqual([]);
    });

    it('dois administradores removem a mesma pessoa: um consegue e o aviso sai uma vez', async () => {
      const results = await Promise.all([
        remove('owner', 'member'),
        remove('admin', 'member'),
        remove('otherAdmin', 'member'),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([204, 404, 404]);
      expect(t.events).toHaveLength(1);
    });

    it('membro promovido no mesmo instante: o ADMIN não consegue removê-lo depois da promoção', async () => {
      // Segura a linha com a promoção ainda não confirmada: o DELETE espera e precisa reavaliar.
      let removal: Promise<{ status: number }> | undefined;
      await t.prisma.$transaction(async (tx) => {
        await tx.officeMember.update({
          where: { officeId_userId: { officeId, userId: member.id } },
          data: { role: 'ADMIN' },
        });
        removal = remove('admin', 'member').then((res) => res);
        await new Promise((resolve) => setTimeout(resolve, 400));
      });

      expect((await removal!).status).toBe(403);
      expect(await t.roleOf(officeId, member)).toBe('ADMIN');
      expect(t.events).toEqual([]);
    });
  });

  describe('PATCH /offices/:id', () => {
    const rename = (actor: string, name: string) =>
      t.call(person(actor), 'patch', `/offices/${officeId}`, { name });

    it.each([
      ['owner', 'OWNER'],
      ['admin', 'ADMIN'],
    ] as const)('%s renomeia e recebe o OfficeDto com o próprio papel', async (actor, role) => {
      const res = await rename(actor, '  <b>Casa</b> nova ').expect(200);
      expect(res.body).toEqual({
        id: officeId,
        name: '<b>Casa</b> nova',
        role,
        memberCount: 5,
        createdAt: expect.any(String),
      });
      const office = await t.prisma.office.findUniqueOrThrow({ where: { id: officeId } });
      expect(office.name).toBe('<b>Casa</b> nova');
    });

    it('MEMBER → 403, de fora → 404, nome curto → 400; o nome fica', async () => {
      await rename('member', 'Tomei conta').expect(403);
      await rename('stranger', 'Tomei conta').expect(404);
      await rename('owner', ' x ').expect(400);
      const office = await t.prisma.office.findUniqueOrThrow({ where: { id: officeId } });
      expect(office.name).toBe('Escritório da Olga');
    });
  });

  it('sem login → 401 em todas as rotas', async () => {
    const base = `/offices/${officeId}`;
    for (const req of [
      t.call(null, 'patch', base, { name: 'Sem login' }),
      t.call(null, 'get', `${base}/members`),
      t.call(null, 'patch', `${base}/members/${member.id}`, { role: 'ADMIN' }),
      t.call(null, 'delete', `${base}/members/${member.id}`),
    ]) {
      expect((await req).status).toBe(401);
    }
    expect(await t.roleOf(officeId, member)).toBe('MEMBER');
  });
});
