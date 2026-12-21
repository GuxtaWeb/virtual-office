import {
  BadRequestException,
  HttpException,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  type ArgumentsHost,
} from '@nestjs/common';
import { ERROR_CODES, type ApiErrorBody } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { z } from 'zod';
import { ApiExceptionFilter } from './api-exception.filter.js';
import { AppException, ERROR_STATUS } from './app-exception.js';

function createHttpHost(headersSent = false) {
  const response = {
    statusCode: 200,
    body: undefined as ApiErrorBody | undefined,
    headersSent,
    ended: false,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: ApiErrorBody) {
      this.body = body;
      return this;
    },
    end() {
      this.ended = true;
      return this;
    },
  };
  const host = {
    getType: () => 'http',
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ method: 'GET', url: '/api/teste' }),
    }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('ApiExceptionFilter', () => {
  const filter = new ApiExceptionFilter();
  let errorLog: MockInstance;

  beforeEach(() => {
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("AppException('EMAIL_TAKEN') vira 409 com code EMAIL_TAKEN", () => {
    const { host, response } = createHttpHost();
    filter.catch(new AppException('EMAIL_TAKEN'), host);

    expect(response.statusCode).toBe(409);
    expect(response.body).toEqual({
      statusCode: 409,
      code: 'EMAIL_TAKEN',
      message: expect.any(String),
    });
    expect(response.body?.message.length).toBeGreaterThan(0);
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('AppException respeita mensagem, status e details informados', () => {
    const { host, response } = createHttpHost();
    filter.catch(new AppException('CONFLICT', 'O mapa mudou.', 409, { currentVersion: 3 }), host);

    expect(response.statusCode).toBe(409);
    expect(response.body).toEqual({
      statusCode: 409,
      code: 'CONFLICT',
      message: 'O mapa mudou.',
      details: { currentVersion: 3 },
    });
  });

  it('ZodError vira 400 VALIDATION_FAILED com details = issues', () => {
    const { host, response } = createHttpHost();
    const result = z.object({ email: z.email(), age: z.int() }).safeParse({ email: 'x', age: 1.5 });
    expect(result.success).toBe(false);

    filter.catch(result.error, host);

    expect(response.statusCode).toBe(400);
    expect(response.body).toEqual({
      statusCode: 400,
      code: 'VALIDATION_FAILED',
      message: expect.any(String),
      details: result.error?.issues,
    });
  });

  it('Error comum vira 500 INTERNAL sem vazar a mensagem, e é registrado no log', () => {
    const { host, response } = createHttpHost();
    filter.catch(new Error('falha ao conectar: senha hunter2'), host);

    expect(response.statusCode).toBe(500);
    expect(response.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL',
      message: expect.any(String),
    });
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
    expect(errorLog).toHaveBeenCalledTimes(1);
  });

  it('valor lançado que não é Error também vira 500 INTERNAL', () => {
    const { host, response } = createHttpHost();
    filter.catch('boom', host);
    expect(response.body).toEqual({
      statusCode: 500,
      code: 'INTERNAL',
      message: expect.any(String),
    });
  });

  it('HttpException do Nest vira o código equivalente sem repassar a mensagem interna', () => {
    const cases: Array<[HttpException, number, string]> = [
      [new NotFoundException('Cannot GET /api/nada'), 404, 'NOT_FOUND'],
      [new BadRequestException('Unexpected token } in JSON'), 400, 'VALIDATION_FAILED'],
      [new PayloadTooLargeException(), 413, 'VALIDATION_FAILED'],
      [new HttpException('Too Many Requests', 429), 429, 'RATE_LIMITED'],
      [new ServiceUnavailableException('db caiu'), 503, 'INTERNAL'],
    ];
    for (const [exception, status, code] of cases) {
      const { host, response } = createHttpHost();
      filter.catch(exception, host);
      expect(response.statusCode).toBe(status);
      expect(response.body).toMatchObject({ statusCode: status, code });
      expect(response.body?.message).not.toMatch(/Cannot GET|Unexpected token|db caiu/);
    }
  });

  it('com a resposta já enviada, só encerra a conexão', () => {
    const { host, response } = createHttpHost(true);
    filter.catch(new AppException('NOT_FOUND'), host);
    expect(response.ended).toBe(true);
    expect(response.body).toBeUndefined();
  });
});

describe('ERROR_STATUS', () => {
  it('cobre todos os códigos de erro do contrato com status 4xx ou 5xx', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_STATUS[code]).toBeLessThan(600);
    }
  });

  it('segue a tabela do plano', () => {
    expect(ERROR_STATUS).toEqual({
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
    });
  });

  it('AppException usa o status padrão do código e expõe code/getStatus', () => {
    const exception = new AppException('ZONE_LOCKED');
    expect(exception).toBeInstanceOf(HttpException);
    expect(exception.code).toBe('ZONE_LOCKED');
    expect(exception.getStatus()).toBe(423);
    expect(exception.message.length).toBeGreaterThan(0);
  });
});
