import {
  createDefaultOfficeMap,
  type AvatarAppearance,
  type OfficeMapData,
  type OfficeRole,
} from '@vo/shared';
import { hashPassword } from '@vo/shared/server';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';

export const DEMO_PASSWORD = 'demo12345';
export const DEMO_OFFICE_ID = 'demo-office';
export const DEMO_OFFICE_NAME = 'Escritório Demo';

export interface SeedUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  avatar: AvatarAppearance;
  role: OfficeRole;
}

export interface SeedData {
  users: SeedUser[];
  office: { id: string; name: string; map: OfficeMapData };
}

const ANA_AVATAR: AvatarAppearance = {
  skin: 'skin-4',
  hair: { style: 'long', color: 'dark-brown' },
  shirt: { style: 'blazer', color: 'teal' },
  pants: { style: 'chinos', color: 'charcoal' },
  shoes: { style: 'loafers', color: 'black' },
  accessory: { style: 'glasses', color: 'black' },
};

const BRUNO_AVATAR: AvatarAppearance = {
  skin: 'skin-6',
  hair: { style: 'curly', color: 'black' },
  shirt: { style: 'hoodie', color: 'orange' },
  pants: { style: 'jeans', color: 'navy' },
  shoes: { style: 'sneakers', color: 'white' },
  accessory: { style: 'headphones', color: 'charcoal' },
};

/** Dados do seed, sem tocar no banco (testável sem Docker). */
export async function buildSeedData(): Promise<SeedData> {
  return {
    users: [
      {
        id: 'demo-ana',
        email: 'ana@demo.local',
        displayName: 'Ana',
        passwordHash: await hashPassword(DEMO_PASSWORD),
        avatar: ANA_AVATAR,
        role: 'OWNER',
      },
      {
        id: 'demo-bruno',
        email: 'bruno@demo.local',
        displayName: 'Bruno',
        passwordHash: await hashPassword(DEMO_PASSWORD),
        avatar: BRUNO_AVATAR,
        role: 'MEMBER',
      },
    ],
    office: { id: DEMO_OFFICE_ID, name: DEMO_OFFICE_NAME, map: createDefaultOfficeMap() },
  };
}

/**
 * Grava o seed. Idempotente: rodar de novo não duplica nada e só redefine a
 * senha dos usuários demo. Mapa e nomes editados depois são preservados.
 */
export async function runSeed(prisma: PrismaClient): Promise<SeedData> {
  const data = await buildSeedData();
  await prisma.$transaction(async (tx) => {
    const userIds: string[] = [];
    for (const u of data.users) {
      const user = await tx.user.upsert({
        where: { email: u.email },
        create: {
          id: u.id,
          email: u.email,
          displayName: u.displayName,
          passwordHash: u.passwordHash,
          avatar: u.avatar as Prisma.InputJsonValue,
        },
        update: { passwordHash: u.passwordHash },
      });
      userIds.push(user.id);
    }

    await tx.office.upsert({
      where: { id: data.office.id },
      create: { id: data.office.id, name: data.office.name, currentMapVersion: 1 },
      update: {},
    });
    await tx.officeMap.upsert({
      where: { officeId_version: { officeId: data.office.id, version: 1 } },
      create: {
        officeId: data.office.id,
        version: 1,
        data: data.office.map as Prisma.InputJsonValue,
      },
      update: {},
    });

    for (const [i, u] of data.users.entries()) {
      const userId = userIds[i]!;
      await tx.officeMember.upsert({
        where: { officeId_userId: { officeId: data.office.id, userId } },
        create: { officeId: data.office.id, userId, role: u.role },
        update: { role: u.role },
      });
    }
  });
  return data;
}
