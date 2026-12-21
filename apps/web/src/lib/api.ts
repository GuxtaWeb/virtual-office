import { isErrorCode, type ApiErrorBody, type AuthResponse, type ErrorCode } from '@vo/shared';
import { API_URL } from './env';

/**
 * Cliente da API REST.
 *
 * - O access token fica só em memória; o refresh token é o cookie httpOnly `vo_refresh`.
 * - Numa resposta 401 de chamada autenticada, renova a sessão uma vez e repete.
 *   O refresh é compartilhado entre chamadas simultâneas: o servidor rotaciona o
 *   cookie e trata a reapresentação de um token antigo como roubo (revoga tudo).
 */

/** Status HTTP de cada código de erro (espelho do mapa da API, Task 5 do plano). */
export const HTTP_STATUS_BY_CODE: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  INVALID_CREDENTIALS: 401,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  CONFLICT: 409,
  INVITE_INVALID: 410,
  ZONE_LOCKED: 423,
  NOT_IN_ZONE: 409,
  NOT_IN_OFFICE: 409,
  PATH_NOT_FOUND: 422,
  OFFICE_FULL: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class ApiError extends Error {
  override readonly name = 'ApiError';
  /** Status HTTP. `0` quando não houve resposta (rede fora, tempo esgotado). */
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/** Erro de um ack do Socket.IO (ou de outro canal sem status HTTP) como `ApiError`. */
export function apiErrorFromCode(code: ErrorCode, message: string): ApiError {
  return new ApiError(HTTP_STATUS_BY_CODE[code], code, message);
}

export const NETWORK_ERROR_MESSAGE =
  'Não foi possível falar com o servidor. Verifique sua conexão.';
const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Entre de novo.';

let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;
const expiredListeners = new Set<() => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Avisa quando a sessão morre (refresh recusado). Devolve a função que cancela o aviso. */
export function onSessionExpired(cb: () => void): () => void {
  expiredListeners.add(cb);
  return () => {
    expiredListeners.delete(cb);
  };
}

/** Descarta o token e avisa os interessados (store de sessão, socket...). */
export function expireSession(): void {
  accessToken = null;
  for (const cb of [...expiredListeners]) {
    try {
      cb();
    } catch (err) {
      console.error('[api] erro num ouvinte de sessão expirada', err);
    }
  }
}

/**
 * Renova a sessão pelo cookie. Devolve `null` se não houver sessão válida
 * (o token em memória é descartado) e rejeita com `ApiError` status 0 se o
 * servidor não responder. Chamadas simultâneas dividem a mesma requisição.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshing ??= doRefresh().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function doRefresh(): Promise<AuthResponse | null> {
  const res = await send('/auth/refresh', { method: 'POST' }, null);
  if (res.status === 401 || res.status === 403) {
    accessToken = null;
    return null;
  }
  if (!res.ok) throw await toApiError(res);
  const body = (await res.json()) as AuthResponse;
  accessToken = body.accessToken;
  return body;
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiOptions {
  /** Padrão: `POST` se houver `body`, senão `GET`. */
  method?: HttpMethod;
  /** Serializado como JSON. */
  body?: unknown;
  /** Manda o access token e renova a sessão em 401. Padrão: `true`. */
  auth?: boolean;
  signal?: AbortSignal;
}

/** Chama `${API_URL}/api${path}` e devolve o JSON da resposta (`undefined` em 204). */
export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const auth = opts.auth ?? true;
  const tokenSent = auth ? accessToken : null;
  let res = await send(path, opts, tokenSent);

  if (res.status === 401 && auth) {
    // Se outra chamada já renovou o token enquanto esta estava no ar, só repete.
    const renewed = accessToken !== null && accessToken !== tokenSent;
    const token = renewed ? accessToken : ((await refreshSession())?.accessToken ?? null);
    if (!token) {
      expireSession();
      throw new ApiError(401, 'UNAUTHORIZED', SESSION_EXPIRED_MESSAGE);
    }
    res = await send(path, opts, token);
    if (res.status === 401) {
      const err = await toApiError(res);
      expireSession();
      throw err;
    }
  }

  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function send(path: string, opts: ApiOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(`${API_URL}/api${path}`, {
      method: opts.method ?? (opts.body === undefined ? 'GET' : 'POST'),
      headers,
      credentials: 'include',
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'INTERNAL', NETWORK_ERROR_MESSAGE, err);
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return isErrorCode(v.code) && typeof v.message === 'string';
}

const FALLBACK_BY_STATUS: Record<number, { code: ErrorCode; message: string }> = {
  400: { code: 'VALIDATION_FAILED', message: 'Os dados enviados são inválidos.' },
  401: { code: 'UNAUTHORIZED', message: 'Você precisa entrar para continuar.' },
  403: { code: 'FORBIDDEN', message: 'Você não tem permissão para isso.' },
  404: { code: 'NOT_FOUND', message: 'Não encontrado.' },
  409: { code: 'CONFLICT', message: 'Houve um conflito com o estado atual.' },
  429: { code: 'RATE_LIMITED', message: 'Muitas tentativas. Espere um pouco e tente de novo.' },
};

async function toApiError(res: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Corpo vazio ou não JSON (proxy, página de erro do servidor...).
  }
  if (isApiErrorBody(body)) return new ApiError(res.status, body.code, body.message, body.details);
  const fallback = FALLBACK_BY_STATUS[res.status] ?? {
    code: 'INTERNAL' as const,
    message: 'O servidor teve um problema. Tente de novo em instantes.',
  };
  return new ApiError(res.status, fallback.code, fallback.message);
}
