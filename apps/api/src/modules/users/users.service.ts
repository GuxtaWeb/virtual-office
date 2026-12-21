import { Injectable, Logger } from '@nestjs/common';
import { Prisma, type User } from '@vo/db';
import {
  avatarAppearanceSchema,
  DEFAULT_AVATAR,
  type AvatarAppearance,
  type UpdateMeInput,
  type UserDto,
} from '@vo/shared';
import { AppException } from '../../common/errors/app-exception.js';
import { DomainEvents } from '../../common/events/domain-events.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** Campos do `User` que entram no `UserDto`. Nunca inclui `passwordHash`. */
export const USER_DTO_SELECT = {
  id: true,
  email: true,
  displayName: true,
  avatar: true,
  createdAt: true,
} as const satisfies Prisma.UserSelect;

/** Linha do `User` com o necessário para montar o `UserDto`. */
export type UserRow = Pick<User, keyof typeof USER_DTO_SELECT>;

const logger = new Logger('UsersService');

/**
 * Perfil do usuário logado (F2-BE-02, docs/API.md §2.2). Toda mudança de nome ou de
 * avatar publica `user.profile-updated` no `DomainEvents`, e o Multiplayer avisa quem
 * está no escritório (`player:updated`, docs/EVENTS.md §10).
 */
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
  ) {}

  /**
   * `User` do banco → `UserDto` da API. Copia só os campos públicos (o hash da senha
   * nunca sai daqui) e valida o avatar salvo: se ele estiver inválido, por exemplo
   * depois de uma mudança no catálogo, vale o `DEFAULT_AVATAR`, e o perfil continua abrindo.
   */
  static toDto(user: UserRow): UserDto {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      avatar: readAvatar(user),
      createdAt: user.createdAt.toISOString(),
    };
  }

  /** `GET /me`. Um token ainda válido de um usuário que não existe mais dá `UNAUTHORIZED`. */
  async getMe(userId: string): Promise<UserDto> {
    return UsersService.toDto(await this.findOrUnauthorized(userId));
  }

  /** `PATCH /me`: muda só o `displayName`. Nome igual ao atual não grava nem publica nada. */
  async updateMe(userId: string, input: UpdateMeInput): Promise<UserDto> {
    const current = await this.findOrUnauthorized(userId);
    if (current.displayName === input.displayName) return UsersService.toDto(current);
    const updated = UsersService.toDto(
      await this.update(userId, { displayName: input.displayName }),
    );
    await this.publishProfile(updated);
    return updated;
  }

  /** `PUT /me/avatar`: salva a aparência inteira (já validada) e publica `user.profile-updated`. */
  async updateAvatar(userId: string, avatar: AvatarAppearance): Promise<UserDto> {
    const updated = UsersService.toDto(
      await this.update(userId, { avatar: avatar as Prisma.InputJsonValue }),
    );
    await this.publishProfile(updated);
    return updated;
  }

  private async findOrUnauthorized(userId: string): Promise<UserRow> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: USER_DTO_SELECT,
    });
    if (!user) throw new AppException('UNAUTHORIZED');
    return user;
  }

  private async update(userId: string, data: Prisma.UserUpdateInput): Promise<UserRow> {
    try {
      return await this.prisma.user.update({
        where: { id: userId },
        data,
        select: USER_DTO_SELECT,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new AppException('UNAUTHORIZED');
      }
      throw error;
    }
  }

  /** Espera os assinantes: quando a resposta sai, o escritório já foi avisado. */
  private publishProfile(user: UserDto): Promise<void> {
    return this.events.emit('user.profile-updated', {
      userId: user.id,
      displayName: user.displayName,
      avatar: user.avatar,
    });
  }
}

function readAvatar(user: UserRow): AvatarAppearance {
  const parsed = avatarAppearanceSchema.safeParse(user.avatar);
  if (parsed.success) return parsed.data;
  logger.warn(`Usuário ${user.id}: o avatar salvo é inválido; usando o avatar padrão.`);
  return structuredClone(DEFAULT_AVATAR);
}
