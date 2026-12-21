import { Catch, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Request, Response } from 'express';
import { toApiErrorBody } from './app-exception.js';

/**
 * Filtro global da API REST: toda resposta de erro sai no formato `ApiErrorBody`.
 * Erros 5xx são registrados no log com a pilha; o cliente só recebe a mensagem genérica.
 * Gateways Socket.IO não passam por aqui: respondem pelo ack com `toAck`.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const body = toApiErrorBody(exception);
    const isHttp = host.getType() === 'http';

    if (body.statusCode >= 500) {
      const request = isHttp ? host.switchToHttp().getRequest<Request>() : undefined;
      const where = request ? `${request.method} ${request.url}` : host.getType();
      this.logger.error(
        `${where} → ${body.statusCode}: ${describe(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    if (!isHttp) return;
    const response = host.switchToHttp().getResponse<Response>();
    if (response.headersSent) {
      response.end();
      return;
    }
    response.status(body.statusCode).json(body);
  }
}

function describe(exception: unknown): string {
  if (exception instanceof Error) return `${exception.name}: ${exception.message}`;
  try {
    return JSON.stringify(exception) ?? String(exception);
  } catch {
    return String(exception);
  }
}
