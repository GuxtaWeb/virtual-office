import type { AuthResponse, ErrorCode, OfficeDto, UserDto } from '@vo/shared';
import { vi } from 'vitest';

/**
 * Apoio dos testes da web (só os `*.test.ts(x)` importam este módulo): respostas
 * HTTP no formato da API (docs/API.md) e um `fetch` falso por rota.
 */

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Resposta de erro com o corpo `ApiErrorBody`. */
export function errorResponse(
  status: number,
  code: ErrorCode,
  message: string,
  details?: unknown,
): Response {
  return jsonResponse(status, { statusCode: status, code, message, details });
}

export const noContent = () => new Response(null, { status: 204 });
export const unauthorized = () => errorResponse(401, 'UNAUTHORIZED', 'Sessão inválida.');

export const ANA: UserDto = {
  id: 'demo-ana',
  email: 'ana@demo.local',
  displayName: 'Ana',
  avatar: {
    skin: 'skin-4',
    hair: { style: 'long', color: 'dark-brown' },
    shirt: { style: 'blazer', color: 'teal' },
    pants: { style: 'chinos', color: 'charcoal' },
    shoes: { style: 'loafers', color: 'black' },
    accessory: { style: 'glasses', color: 'black' },
  },
  createdAt: '2026-12-21T15:00:00.000Z',
};

export function authResponse(user: UserDto = ANA, accessToken = 'tok-ana'): AuthResponse {
  return { accessToken, expiresIn: 900, user };
}

export function office(overrides: Partial<OfficeDto> = {}): OfficeDto {
  return {
    id: 'demo-office',
    name: 'Escritório Demo',
    role: 'OWNER',
    memberCount: 2,
    createdAt: '2026-12-21T15:00:00.000Z',
    ...overrides,
  };
}

/** Uma `Response`, ou qualquer outro valor, que vira JSON com status 200. */
type Handler = (init: RequestInit | undefined) => unknown;

/**
 * `fetch` falso que responde por `"MÉTODO /rota"` (rota relativa a `/api`, com a
 * query). Rota sem resposta definida falha o teste.
 */
export function createFetchRouter(routes: Record<string, Handler>) {
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input));
    const key = `${init?.method ?? 'GET'} ${url.pathname.replace(/^\/api/, '')}${url.search}`;
    const handler = routes[key];
    if (!handler) throw new Error(`fetch inesperado no teste: ${key}`);
    const result = await handler(init);
    return result instanceof Response ? result : jsonResponse(200, result);
  });
}

/** Corpo JSON enviado numa chamada do `fetch` falso. */
export function sentBody(call: Parameters<typeof fetch>): unknown {
  const body = call[1]?.body;
  return typeof body === 'string' ? JSON.parse(body) : undefined;
}
