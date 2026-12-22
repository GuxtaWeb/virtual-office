import { REFRESH_COOKIE_NAME } from '@vo/shared';
import type { CookieOptions, Request, Response } from 'express';
import { REFRESH_TOKEN_TTL_MS } from './sessions.service.js';

/** O navegador só manda o cookie para `/api/auth/*` (docs/API.md §1.2). */
export const REFRESH_COOKIE_PATH = '/api/auth';

/**
 * Atributos do `vo_refresh` (docs/API.md §1.2): `HttpOnly`, `SameSite=Lax`, `Path=/api/auth` e,
 * com a web em https, `Secure`.
 */
const cookieOptions = (secure: boolean): CookieOptions => ({
  httpOnly: true,
  sameSite: 'lax',
  path: REFRESH_COOKIE_PATH,
  secure,
});

/** Grava o refresh token no cookie, com `Max-Age` de `REFRESH_TOKEN_TTL_DAYS` (2 592 000 s). */
export function setRefreshCookie(res: Response, token: string, secure: boolean): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    ...cookieOptions(secure),
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

/** Apaga o cookie (mesmo nome e mesmo caminho, expirado em 1970). */
export function clearRefreshCookie(res: Response, secure: boolean): void {
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions(secure));
}

/** Refresh token do cookie, ou `undefined`. Valores que o cookie-parser converte em objeto são ignorados. */
export function readRefreshCookie(req: Request): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' ? value : undefined;
}
