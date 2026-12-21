import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { AppException } from '../errors/app-exception.js';
import type { TypedSocket } from '../realtime/realtime-emitter.service.js';
import type { AuthenticatedRequest } from './jwt-auth.guard.js';
import type { AuthUser } from './token.service.js';

/**
 * Usuário autenticado: `req.user` no HTTP (preenchido pelo `JwtAuthGuard`) ou
 * `socket.data.user` num gateway (preenchido no handshake pelo `AppIoAdapter`).
 * Sem usuário, por exemplo numa rota que esqueceu o guard, responde 401 em vez
 * de entregar `undefined`.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const user =
      context.getType() === 'ws'
        ? context.switchToWs().getClient<TypedSocket>().data?.user
        : context.switchToHttp().getRequest<AuthenticatedRequest>().user;
    if (!user) throw new AppException('UNAUTHORIZED');
    return user;
  },
);
