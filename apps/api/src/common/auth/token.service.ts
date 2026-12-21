import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { AppException } from '../errors/app-exception.js';

/** Usuário autenticado (claims `sub` e `email` do access token). */
export interface AuthUser {
  userId: string;
  email: string;
}

export interface VerifiedAccessToken {
  user: AuthUser;
  /** Quando o token expira (ms epoch). */
  expiresAt: number;
}

const accessTokenPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.string().min(1),
  exp: z.number(),
});

/**
 * Access tokens JWT (HS256, `sub` + `email`, validade `ACCESS_TOKEN_TTL_SEC`).
 * Segredo, algoritmo e validade são configurados no `AuthCoreModule`.
 */
@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  signAccessToken(user: AuthUser): string {
    return this.jwt.sign({ sub: user.userId, email: user.email });
  }

  /** Lança `AppException('UNAUTHORIZED')` se o token faltar, for inválido ou tiver expirado. */
  verifyAccessToken(token: string): AuthUser {
    return this.verifyAccessTokenWithExpiry(token).user;
  }

  /** Como `verifyAccessToken`, mas também diz quando o token expira (usado pelo Socket.IO). */
  verifyAccessTokenWithExpiry(token: string): VerifiedAccessToken {
    let payload: unknown;
    try {
      payload = this.jwt.verify(token);
    } catch {
      throw new AppException('UNAUTHORIZED');
    }
    const parsed = accessTokenPayloadSchema.safeParse(payload);
    if (!parsed.success) throw new AppException('UNAUTHORIZED');
    return {
      user: { userId: parsed.data.sub, email: parsed.data.email },
      expiresAt: parsed.data.exp * 1000,
    };
  }
}
