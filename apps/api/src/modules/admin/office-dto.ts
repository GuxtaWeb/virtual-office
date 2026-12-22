import type { Prisma } from '@vo/db';
import type { OfficeDto } from '@vo/shared';

/** `OfficeDto` do escritório para um membro, com o papel dele, ou `null` se não for membro. */
export async function readOfficeDto(
  db: Prisma.TransactionClient,
  officeId: string,
  userId: string,
): Promise<OfficeDto | null> {
  const member = await db.officeMember.findUnique({
    where: { officeId_userId: { officeId, userId } },
    select: {
      role: true,
      office: {
        select: {
          id: true,
          name: true,
          createdAt: true,
          _count: { select: { members: true } },
        },
      },
    },
  });
  if (!member) return null;
  const { role, office } = member;
  return {
    id: office.id,
    name: office.name,
    role,
    memberCount: office._count.members,
    createdAt: office.createdAt.toISOString(),
  };
}
