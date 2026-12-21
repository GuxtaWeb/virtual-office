import { Injectable, Logger } from '@nestjs/common';
import { DEFAULT_AVATAR, avatarAppearanceSchema, type AvatarAppearance } from '@vo/shared';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface PlayerProfile {
  displayName: string;
  avatar: AvatarAppearance;
}

/** As poucas leituras do Postgres que o tempo real faz: nome do escritório, perfil e vínculos. */
@Injectable()
export class PlayerDirectory {
  private readonly logger = new Logger(PlayerDirectory.name);

  constructor(private readonly prisma: PrismaService) {}

  async getOfficeName(officeId: string): Promise<string | null> {
    const office = await this.prisma.office.findUnique({
      where: { id: officeId },
      select: { name: true },
    });
    return office?.name ?? null;
  }

  /** Nome e avatar. Um avatar salvo inválido vira o padrão, para não impedir a entrada. */
  async getProfile(userId: string): Promise<PlayerProfile | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { displayName: true, avatar: true },
    });
    if (!user) return null;
    const avatar = avatarAppearanceSchema.safeParse(user.avatar);
    if (!avatar.success) {
      this.logger.warn(`Avatar inválido salvo para ${userId}; usando o padrão.`);
    }
    return { displayName: user.displayName, avatar: avatar.success ? avatar.data : DEFAULT_AVATAR };
  }

  /** Ids dos escritórios de que o usuário é membro. */
  async listOfficeIds(userId: string): Promise<string[]> {
    const memberships = await this.prisma.officeMember.findMany({
      where: { userId },
      select: { officeId: true },
    });
    return memberships.map((membership) => membership.officeId);
  }
}
