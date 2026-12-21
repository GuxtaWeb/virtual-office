import { Injectable, Logger } from '@nestjs/common';
import type { Prisma, User } from '@vo/db';
import {
  avatarAppearanceSchema,
  DEFAULT_AVATAR,
  type AvatarAppearance,
  type UserDto,
} from '@vo/shared';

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

/** Perfil do usuário logado (F2-BE-02). */
@Injectable()
export class UsersService {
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
}

function readAvatar(user: UserRow): AvatarAppearance {
  const parsed = avatarAppearanceSchema.safeParse(user.avatar);
  if (parsed.success) return parsed.data;
  logger.warn(`Usuário ${user.id}: o avatar salvo é inválido; usando o avatar padrão.`);
  return structuredClone(DEFAULT_AVATAR);
}
