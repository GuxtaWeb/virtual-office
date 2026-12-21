import { HttpException } from '@nestjs/common';
import type { ApiErrorBody, ErrorCode } from '@vo/shared';
import { z } from 'zod';

/** Status HTTP padrão de cada código de erro do contrato. */
export const ERROR_STATUS = {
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

/** Mensagem padrão (pt-BR) de cada código, usada quando quem lança não informa outra. */
export const ERROR_MESSAGES = {
  VALIDATION_FAILED: 'Dados inválidos.',
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  EMAIL_TAKEN: 'Este e-mail já está cadastrado.',
  UNAUTHORIZED: 'Sessão inválida ou expirada. Entre de novo.',
  FORBIDDEN: 'Você não tem permissão para fazer isso.',
  NOT_FOUND: 'Não encontrado.',
  CONFLICT: 'Conflito com o estado atual. Atualize e tente de novo.',
  RATE_LIMITED: 'Muitas tentativas. Aguarde um pouco e tente de novo.',
  INVITE_INVALID: 'Convite inválido ou expirado.',
  ZONE_LOCKED: 'A sala está trancada.',
  NOT_IN_ZONE: 'Você não está nesta sala.',
  NOT_IN_OFFICE: 'Você não está no escritório.',
  PATH_NOT_FOUND: 'Não há caminho até esse lugar.',
  OFFICE_FULL: 'O escritório está cheio.',
  INTERNAL: 'Erro interno. Tente de novo em instantes.',
} as const satisfies Record<ErrorCode, string>;

/**
 * Erro de negócio da API. Vira `ApiErrorBody` no HTTP (pelo `ApiExceptionFilter`)
 * e `{ ok: false, error }` nos acks do Socket.IO (pelo `toAck`).
 *
 * `throw new AppException('EMAIL_TAKEN')` usa o status e a mensagem padrão do código.
 */
export class AppException extends HttpException {
  readonly code: ErrorCode;
  readonly details: unknown;

  constructor(
    code: ErrorCode,
    message: string = ERROR_MESSAGES[code],
    status: number = ERROR_STATUS[code],
    details?: unknown,
  ) {
    const body: ApiErrorBody =
      details === undefined
        ? { statusCode: status, code, message }
        : { statusCode: status, code, message, details };
    super(body, status);
    this.code = code;
    this.details = details;
  }

  toBody(): ApiErrorBody {
    return { ...(this.getResponse() as ApiErrorBody) };
  }
}

/** Código do contrato para uma `HttpException` genérica do Nest, pelo status. */
const CODE_BY_STATUS: Partial<Record<number, ErrorCode>> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
};

const MESSAGE_BY_STATUS: Partial<Record<number, string>> = {
  413: 'Requisição grande demais.',
  415: 'Tipo de conteúdo não suportado. Envie JSON.',
};

function internalError(statusCode = 500): ApiErrorBody {
  return { statusCode, code: 'INTERNAL', message: ERROR_MESSAGES.INTERNAL };
}

/**
 * Converte qualquer valor lançado no corpo de erro do contrato:
 * - `AppException`: o próprio corpo;
 * - `ZodError`: 400 `VALIDATION_FAILED` com `details` = issues;
 * - `HttpException` do Nest (404 de rota, JSON malformado, 413...): código pelo status,
 *   com mensagem própria (a do Nest pode trazer detalhes internos e está em inglês);
 * - qualquer outro: 500 `INTERNAL`, sem repassar a mensagem original.
 */
export function toApiErrorBody(exception: unknown): ApiErrorBody {
  if (exception instanceof AppException) return exception.toBody();

  // `$ZodError` cobre o ZodError do zod clássico e o do zod/mini.
  if (exception instanceof z.core.$ZodError) {
    return {
      statusCode: ERROR_STATUS.VALIDATION_FAILED,
      code: 'VALIDATION_FAILED',
      message: ERROR_MESSAGES.VALIDATION_FAILED,
      details: exception.issues,
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (!Number.isInteger(status) || status < 400 || status > 599) return internalError();
    if (status >= 500) return internalError(status);
    const code = CODE_BY_STATUS[status] ?? 'VALIDATION_FAILED';
    return { statusCode: status, code, message: MESSAGE_BY_STATUS[status] ?? ERROR_MESSAGES[code] };
  }

  return internalError();
}
