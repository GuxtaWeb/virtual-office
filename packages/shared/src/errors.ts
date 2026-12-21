export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'INVALID_CREDENTIALS',
  'EMAIL_TAKEN',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMITED',
  'INVITE_INVALID',
  'ZONE_LOCKED',
  'NOT_IN_ZONE',
  'NOT_IN_OFFICE',
  'PATH_NOT_FOUND',
  'OFFICE_FULL',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/** Corpo de toda resposta de erro da API REST. */
export interface ApiErrorBody {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: unknown;
}

/** Resposta de todo evento Socket.IO com acknowledgement. */
export type Ack<T> =
  { ok: true; data: T } | { ok: false; error: { code: ErrorCode; message: string } };

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Status HTTP de cada código de erro. Fonte única: a API usa para responder e a
 * web, para converter erros de ack do Socket.IO em `ApiError`.
 */
export const ERROR_HTTP_STATUS = {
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
} as const satisfies Record<ErrorCode, number>;
