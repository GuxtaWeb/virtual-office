import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import type { Env } from './config/env.js';

export const API_PREFIX = 'api';

/** Um mapa 64×64 salvo pelo editor (`PUT /offices/:id/map`) passa dos 100 kB padrão do Express. */
export const JSON_BODY_LIMIT = '1mb';

/**
 * Configuração HTTP comum ao `main.ts` e aos testes e2e: prefixo `/api`, CORS só
 * para a web (com credenciais, para o cookie do refresh token), cookies, limite do
 * JSON, o IP de quem chama atrás de um proxy e o filtro de erros no formato `ApiErrorBody`.
 */
export function configureApp(app: NestExpressApplication, env: Env): void {
  app.setGlobalPrefix(API_PREFIX);
  // Lista (e não string): só a origem da web recebe Access-Control-Allow-Origin.
  app.enableCors({ origin: [env.WEB_ORIGIN], credentials: true });
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(cookieParser());
  app.useBodyParser('json', { limit: JSON_BODY_LIMIT });
  app.useGlobalFilters(new ApiExceptionFilter());
}
