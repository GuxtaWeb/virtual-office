import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  loginInputSchema,
  registerInputSchema,
  type AuthResponse,
  type LoginInput,
  type RegisterInput,
} from '@vo/shared';
import type { Request, Response } from 'express';
import { AppException } from '../../common/errors/app-exception.js';
import { ZodPipe } from '../../common/validation/zod.js';
import { ENV, type Env } from '../../config/env.js';
import { AuthRateLimiter, type AuthAttempt } from './auth-rate-limiter.js';
import { AuthService } from './auth.service.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';
import type { SessionMeta } from './sessions.service.js';

/**
 * `/api/auth/*` (docs/API.md §2.2). O refresh token só circula no cookie `vo_refresh`;
 * o corpo devolve o `AuthResponse`, com o access token. Respostas com token não vão para cache.
 */
@Controller('auth')
export class AuthController {
  /** Com a web em https, o navegador só manda o cookie por https. */
  private readonly secureCookie: boolean;

  constructor(
    private readonly auth: AuthService,
    private readonly limiter: AuthRateLimiter,
    @Inject(ENV) env: Env,
  ) {
    this.secureCookie = env.WEB_ORIGIN.startsWith('https:');
  }

  /** 201 `AuthResponse` + cookie. 409 `EMAIL_TAKEN`, 429 `RATE_LIMITED` (com `Retry-After`). */
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  async register(
    @Body(new ZodPipe(registerInputSchema)) input: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    requireAllowed(await this.limiter.register(clientIp(req)), res);
    const issued = await this.auth.register(input, sessionMeta(req));
    setRefreshCookie(res, issued.refreshToken, this.secureCookie);
    return issued.auth;
  }

  /** 200 `AuthResponse` + cookie. 401 `INVALID_CREDENTIALS`, 429 `RATE_LIMITED` (com `Retry-After`). */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body(new ZodPipe(loginInputSchema)) input: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    requireAllowed(await this.limiter.login(clientIp(req), input.email), res);
    const issued = await this.auth.login(input, sessionMeta(req));
    setRefreshCookie(res, issued.refreshToken, this.secureCookie);
    return issued.auth;
  }

  /** Sem corpo: lê o cookie, gira o token e devolve 200 `AuthResponse` + cookie novo. 401 `UNAUTHORIZED`. */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    try {
      const issued = await this.auth.refresh(readRefreshCookie(req), sessionMeta(req));
      setRefreshCookie(res, issued.refreshToken, this.secureCookie);
      return issued.auth;
    } catch (error) {
      // Token ausente, inválido, vencido ou reusado: o navegador para de mandar um cookie
      // morto. Numa falha inesperada (500), o cookie fica: o token pode continuar válido.
      if (error instanceof AppException && error.code === 'UNAUTHORIZED') {
        clearRefreshCookie(res, this.secureCookie);
      }
      throw error;
    }
  }

  /** Revoga a sessão do cookie, apaga o cookie e responde sempre 204. */
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    // Antes de revogar: mesmo se o banco falhar, o cookie sai deste navegador.
    clearRefreshCookie(res, this.secureCookie);
    await this.auth.logout(readRefreshCookie(req));
  }
}

function requireAllowed(attempt: AuthAttempt, res: Response): void {
  if (attempt.allowed) return;
  res.setHeader('Retry-After', String(attempt.retryAfterSec));
  throw new AppException('RATE_LIMITED');
}

/** IP de quem chama, para os limites de entrada. Atrás de um proxy, é o que ele viu (`TRUST_PROXY`). */
function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? 'desconhecido';
}

function sessionMeta(req: Request): SessionMeta {
  return { userAgent: req.get('user-agent') ?? null };
}
