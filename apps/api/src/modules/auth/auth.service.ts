import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Prisma } from '@vo/db';
import {
  ACCESS_TOKEN_TTL_SEC,
  randomAvatar,
  type AuthResponse,
  type LoginInput,
  type RegisterInput,
} from '@vo/shared';
import { generateToken, hashPassword, verifyPassword } from '@vo/shared/server';
import { TokenService } from '../../common/auth/token.service.js';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { OfficesService } from '../offices/offices.service.js';
import { USER_DTO_SELECT, UsersService, type UserRow } from '../users/users.service.js';
import { SessionsService, type SessionMeta } from './sessions.service.js';

/** Resposta do cadastro, do login e do refresh, mais o refresh token que vai no cookie. */
export interface IssuedSession {
  auth: AuthResponse;
  refreshToken: string;
}

/** Nome do escritório que todo cadastro ganha. Cabe no `officeNameSchema` (até 48 caracteres). */
export function personalOfficeName(displayName: string): string {
  return `Escritório de ${displayName}`;
}

/**
 * Cadastro, login, refresh e logout (F2-BE-01, docs/API.md §2.2).
 * O limite de tentativas de login fica no `AuthController`, que conhece o IP.
 */
@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private dummyHashPromise: Promise<string> | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly sessions: SessionsService,
    private readonly offices: OfficesService,
  ) {}

  /** Prepara o hash descartável na subida, para o primeiro login sem usuário não demorar o dobro. */
  onModuleInit(): void {
    this.dummyHash().catch((error: unknown) => {
      this.logger.error(`Falha ao preparar o hash descartável: ${String(error)}`);
    });
  }

  /**
   * Cria, numa transação, o usuário (avatar `randomAvatar()`), o escritório pessoal com o
   * mapa padrão (versão 1, com o usuário como OWNER) e a sessão. E-mail já usado → `EMAIL_TAKEN`.
   */
  async register(input: RegisterInput, meta: SessionMeta): Promise<IssuedSession> {
    if (await this.emailExists(input.email)) throw new AppException('EMAIL_TAKEN');
    // O argon2 roda fora da transação, para ela durar pouco.
    const passwordHash = await hashPassword(input.password);
    try {
      const { user, refreshToken } = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: input.email,
            passwordHash,
            displayName: input.displayName,
            avatar: randomAvatar() as Prisma.InputJsonValue,
          },
          select: USER_DTO_SELECT,
        });
        await this.offices.createWithOwner(tx, created.id, personalOfficeName(created.displayName));
        return { user: created, refreshToken: await this.sessions.issue(tx, created.id, meta) };
      });
      return { auth: this.authResponse(user), refreshToken };
    } catch (error) {
      // Dois cadastros simultâneos com o mesmo e-mail: o segundo esbarra no índice único.
      if (isUniqueViolation(error) && (await this.emailExists(input.email))) {
        throw new AppException('EMAIL_TAKEN');
      }
      throw error;
    }
  }

  /**
   * Confere e-mail e senha e abre uma sessão nova (família nova). Senha errada e e-mail
   * inexistente dão o mesmo `INVALID_CREDENTIALS`, com a mesma mensagem e quase o mesmo
   * tempo: sem usuário, a senha é conferida contra um hash descartável.
   */
  async login(input: LoginInput, meta: SessionMeta): Promise<IssuedSession> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { ...USER_DTO_SELECT, passwordHash: true },
    });
    const valid = await verifyPassword(
      user?.passwordHash ?? (await this.dummyHash()),
      input.password,
    );
    if (!user || !valid) throw new AppException('INVALID_CREDENTIALS');

    await this.sessions.purgeExpired(user.id);
    const refreshToken = await this.sessions.issue(this.prisma, user.id, meta);
    return { auth: this.authResponse(user), refreshToken };
  }

  /** Gira o refresh token do cookie (`SessionsService.rotate`) e devolve um `AuthResponse` novo. */
  async refresh(token: string | undefined, meta: SessionMeta): Promise<IssuedSession> {
    const rotated = await this.sessions.rotate(token, meta);
    return { auth: this.authResponse(rotated.user), refreshToken: rotated.token };
  }

  /** Revoga a sessão do cookie (a família inteira). Sem cookie, não faz nada. */
  async logout(token: string | undefined): Promise<void> {
    await this.sessions.revoke(token);
  }

  private authResponse(user: UserRow): AuthResponse {
    return {
      accessToken: this.tokens.signAccessToken({ userId: user.id, email: user.email }),
      expiresIn: ACCESS_TOKEN_TTL_SEC,
      user: UsersService.toDto(user),
    };
  }

  private async emailExists(email: string): Promise<boolean> {
    const user = await this.prisma.user.findUnique({ where: { email }, select: { id: true } });
    return user !== null;
  }

  /** Hash argon2id de uma senha aleatória, calculado uma vez (de novo, só se falhar). */
  private dummyHash(): Promise<string> {
    this.dummyHashPromise ??= hashPassword(generateToken()).catch((error: unknown) => {
      this.dummyHashPromise = undefined;
      throw error;
    });
    return this.dummyHashPromise;
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
