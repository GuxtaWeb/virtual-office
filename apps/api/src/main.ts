import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { API_PREFIX, configureApp } from './app.setup.js';
import { InvalidEnvError, loadEnv } from './config/env.js';
import { loadRootEnvFile } from './config/load-env.js';
import { AppIoAdapter } from './infra/socket/app-io.adapter.js';

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  // Falha rápida: sem variável obrigatória ou com segredo fraco, a API não sobe.
  loadRootEnvFile();
  const env = loadEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(env));
  try {
    configureApp(app, env);
    app.useWebSocketAdapter(new AppIoAdapter(app));
    app.enableShutdownHooks();
    await app.listen(env.API_PORT);
  } catch (error) {
    await app.close().catch(() => undefined);
    throw error;
  }
  logger.log(`API ouvindo em http://localhost:${env.API_PORT}/${API_PREFIX} (${env.NODE_ENV}).`);
}

bootstrap().catch((error: unknown) => {
  if (error instanceof InvalidEnvError) {
    logger.error(error.message);
  } else {
    logger.error(
      error instanceof Error ? error.message : String(error),
      error instanceof Error ? error.stack : undefined,
    );
  }
  process.exitCode = 1;
  // Garante a saída mesmo se algo ainda segurar o event loop (sem cortar o log acima).
  setTimeout(() => process.exit(1), 2_000).unref();
});
