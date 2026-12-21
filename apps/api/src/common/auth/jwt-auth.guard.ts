import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../errors/app-exception.js';
import { TokenService, type AuthUser } from './token.service.js';

export interface AuthenticatedRequest extends Request {
  /** Preenchido pelo `JwtAuthGuard`. */
  user?: AuthUser;
}

const BEARER = /^Bearer[ \t]+(\S+)[ \t]*$/i;

/** Token do header `Authorization: Bearer <token>`, ou `null`. */
export function extractBearerToken(header: string | undefined): string | null {
  return header?.match(BEARER)?.[1] ?? null;
}

/**
 * Exige `Authorization: Bearer <access token>` e coloca o usuário em `req.user`.
 * Uso: `@UseGuards(JwtAuthGuard)` no controller ou na rota, com `@CurrentUser()`.
 * Responde 401 `UNAUTHORIZED` se o token faltar, for inválido ou tiver expirado.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly tokens: TokenService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) throw new AppException('UNAUTHORIZED');
    request.user = this.tokens.verifyAccessToken(token);
    return true;
  }
}
