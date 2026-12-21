import { Injectable } from '@nestjs/common';
import type { OfficeRole } from '@vo/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AppException } from '../errors/app-exception.js';

/** Papéis no escritório: quem é membro e com qual papel. */
@Injectable()
export class OfficeAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Papel do usuário no escritório, ou `null` se não for membro (ou o escritório não existir). */
  async getRole(officeId: string, userId: string): Promise<OfficeRole | null> {
    const member = await this.prisma.officeMember.findUnique({
      where: { officeId_userId: { officeId, userId } },
      select: { role: true },
    });
    return member?.role ?? null;
  }

  /**
   * Exige que o usuário seja membro e, se `allowed` vier, que tenha um desses papéis.
   * Quem não é membro recebe `NOT_FOUND`, para não revelar que o escritório existe;
   * papel não permitido recebe `FORBIDDEN`.
   */
  async requireRole(
    officeId: string,
    userId: string,
    allowed?: readonly OfficeRole[],
  ): Promise<OfficeRole> {
    const role = await this.getRole(officeId, userId);
    if (role === null) throw new AppException('NOT_FOUND', 'Escritório não encontrado.');
    if (allowed && !allowed.includes(role)) throw new AppException('FORBIDDEN');
    return role;
  }
}
