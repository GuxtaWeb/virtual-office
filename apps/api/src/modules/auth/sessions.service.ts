import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '@vo/db';
import { REFRESH_TOKEN_TTL_DAYS } from '@vo/shared';
import { generateToken, sha256 } from '@vo/shared/server';
import { randomUUID } from 'node:crypto';
import { AppException } from '../../common/errors/app-exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { USER_DTO_SELECT, type UserRow } from '../users/users.service.js';

/** Validade de cada refresh token e do cookie `vo_refresh`: `REFRESH_TOKEN_TTL_DAYS` em ms. */
export const REFRESH_TOKEN_TTL_MS = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

/**
 * Formato aceito para um refresh token. O `generateToken()` gera 43 caracteres base64url;
 * a folga só evita consultar o banco com lixo.
 */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

/** Tamanho máximo do User-Agent guardado na sessão. */
const USER_AGENT_MAX_LENGTH = 512;

export interface SessionMeta {
  /** User-Agent de quem abriu a sessão, só para referência. */
  userAgent: string | null;
}

export interface RotatedSession {
  /** Refresh token novo, que vai no cookie. */
  token: string;
  /** Dono da sessão. */
  user: UserRow;
}

/** Outra requisição girou o mesmo token durante esta rotação. Desfaz a transação. */
class ConcurrentRotationError extends Error {}

/**
 * Refresh tokens (`Session`): emissão, rotação com detecção de reuso e revogação.
 *
 * - O banco guarda só `sha256(token)`; o token em si só existe no cookie.
 * - Cada login abre uma família (`Session.family`). Cada refresh cria a sessão seguinte
 *   na mesma família e revoga a anterior (`revokedAt` e `replacedById`).
 * - Um token já revogado que volta (reuso, provável roubo) revoga a família inteira:
 *   quem roubou e quem foi roubado caem no login (docs/API.md §1.2).
 */
@Injectable()
export class SessionsService {
  private readonly logger = new Logger(SessionsService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Abre uma família nova e devolve o refresh token. `db` pode ser o cliente de uma transação. */
  async issue(db: Prisma.TransactionClient, userId: string, meta: SessionMeta): Promise<string> {
    const token = generateToken();
    await db.session.create({
      data: this.sessionData(userId, token, randomUUID(), meta),
      select: { id: true },
    });
    return token;
  }

  /**
   * Gira o refresh token: devolve um token novo na mesma família e revoga o atual.
   * Lança `UNAUTHORIZED` se o token faltar, for desconhecido, estiver vencido ou já
   * tiver sido revogado; neste último caso, revoga antes a família inteira.
   */
  async rotate(token: string | undefined, meta: SessionMeta): Promise<RotatedSession> {
    if (!isWellFormed(token)) throw unauthorized();
    const current = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      select: {
        id: true,
        userId: true,
        family: true,
        expiresAt: true,
        revokedAt: true,
        user: { select: USER_DTO_SELECT },
      },
    });
    if (!current) throw unauthorized();
    if (current.revokedAt !== null) {
      this.logger.warn(
        `Refresh token revogado reapresentado (usuário ${current.userId}): família revogada.`,
      );
      await this.revokeFamily(current.family);
      throw unauthorized();
    }
    if (current.expiresAt.getTime() <= Date.now()) throw unauthorized();

    const next = generateToken();
    try {
      await this.prisma.$transaction(async (tx) => {
        const created = await tx.session.create({
          data: this.sessionData(current.userId, next, current.family, meta),
          select: { id: true },
        });
        // Compare-and-set: um único UPDATE ... WHERE "revokedAt" IS NULL. Duas rotações
        // simultâneas do mesmo token disputam a mesma linha, e só a primeira a altera.
        const claimed = await tx.session.updateMany({
          where: { id: current.id, revokedAt: null },
          data: { revokedAt: new Date(), replacedById: created.id },
        });
        if (claimed.count !== 1) throw new ConcurrentRotationError();
      });
    } catch (error) {
      if (!(error instanceof ConcurrentRotationError)) throw error;
      this.logger.warn(
        `Refresh token girado duas vezes ao mesmo tempo (usuário ${current.userId}): família revogada.`,
      );
      await this.revokeFamily(current.family);
      throw unauthorized();
    }
    return { token: next, user: current.user };
  }

  /** Logout: revoga a família do token. Token ausente, malformado ou desconhecido não faz nada. */
  async revoke(token: string | undefined): Promise<void> {
    if (!isWellFormed(token)) return;
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      select: { family: true },
    });
    if (session) await this.revokeFamily(session.family);
  }

  /**
   * Apaga as sessões vencidas do usuário. As revogadas ficam até vencer: são elas que
   * denunciam o reuso de um token roubado.
   */
  async purgeExpired(userId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { userId, expiresAt: { lt: new Date() } } });
  }

  private async revokeFamily(family: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { family, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private sessionData(userId: string, token: string, family: string, meta: SessionMeta) {
    return {
      userId,
      tokenHash: sha256(token),
      family,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      userAgent: meta.userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
    };
  }
}

function isWellFormed(token: string | undefined): token is string {
  return typeof token === 'string' && TOKEN_SHAPE.test(token);
}

function unauthorized(): AppException {
  return new AppException('UNAUTHORIZED');
}
