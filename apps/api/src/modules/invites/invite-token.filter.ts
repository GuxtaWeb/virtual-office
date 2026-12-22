import { Catch, type ArgumentsHost } from '@nestjs/common';
import type { Request } from 'express';
import { ApiExceptionFilter } from '../../common/errors/api-exception.filter.js';

const HIDDEN = '[convite]';

/**
 * O mesmo tratamento de erros da API, para as rotas com o token do convite no caminho. O filtro
 * global escreve no log a URL e a mensagem dos erros 5xx; aqui o token sai das duas antes.
 */
@Catch()
export class InviteTokenFilter extends ApiExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<Request>();
    const token = request.params['token'];
    if (typeof token === 'string' && token !== '') {
      const hide = (text: string) =>
        text.replaceAll(token, HIDDEN).replaceAll(encodeURIComponent(token), HIDDEN);
      request.url = hide(request.url);
      if (exception instanceof Error) {
        exception.message = hide(exception.message);
        if (exception.stack) exception.stack = hide(exception.stack);
      }
    }
    super.catch(exception, host);
  }
}
