import { z } from 'zod';

/** Token de injeção do ambiente validado (`Env`), provido pelo `ConfigModule`. */
export const ENV = Symbol('ENV');

const MISSING = 'obrigatória e não definida';

/** Mensagem para valor ausente ou, se presente, para valor inválido. */
function messages(invalid: string) {
  return {
    error: (issue: { input?: unknown }) => (issue.input === undefined ? MISSING : invalid),
  };
}

function urlVar(protocol: RegExp, example: string) {
  return z.url({ protocol, ...messages(`precisa ser uma URL como ${example}`) });
}

const textVar = () => z.string(messages('precisa ser texto')).min(1, MISSING);

const PORT_MESSAGE = 'precisa ser uma porta entre 1 e 65535';

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'], { error: 'use development, test ou production' })
    .default('development'),
  API_PORT: z.coerce
    .number({ error: PORT_MESSAGE })
    .int(PORT_MESSAGE)
    .min(1, PORT_MESSAGE)
    .max(65_535, PORT_MESSAGE)
    .default(4000),
  DATABASE_URL: urlVar(/^postgres(ql)?$/, 'postgresql://usuario:senha@localhost:5432/banco'),
  REDIS_URL: urlVar(/^rediss?$/, 'redis://localhost:6379'),
  JWT_SECRET: z
    .string(messages('precisa ser texto'))
    .min(32, 'fraca demais: use pelo menos 32 caracteres aleatórios'),
  /** Origem da web (CORS e Socket.IO). Normalizada para a origem, sem barra final. */
  WEB_ORIGIN: urlVar(/^https?$/, 'http://localhost:3000').transform(
    (value) => new URL(value).origin,
  ),
  LIVEKIT_URL: urlVar(/^(wss?|https?)$/, 'ws://localhost:7880'),
  LIVEKIT_API_KEY: textVar(),
  LIVEKIT_API_SECRET: textVar(),
  /**
   * Começo do nome das salas do LiveKit. Ambientes que dividem um servidor LiveKit (dev, worktrees,
   * E2E) usam prefixos diferentes, para não se ouvirem nem tirarem as pessoas uns dos outros.
   */
  LIVEKIT_ROOM_PREFIX: z
    .string()
    .regex(/^[a-z0-9-]+:$/, 'use minúsculas, números e hífen, com dois-pontos no fim, como e2e:')
    .or(z.literal(''))
    .default(''),
});

export type Env = Readonly<z.output<typeof envSchema>>;

/** Erro de configuração: a mensagem já lista cada variável com problema. */
export class InvalidEnvError extends Error {
  override readonly name = 'InvalidEnvError';
}

/**
 * Valida as variáveis de ambiente e devolve um `Env` imutável.
 * Variável vazia conta como ausente. Lança `InvalidEnvError` com a lista das
 * variáveis inválidas (nunca com os valores, que podem ser segredos).
 */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const defined = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );
  const result = envSchema.safeParse(defined);
  if (result.success) return Object.freeze(result.data);

  const problems = result.error.issues.map(
    (issue) => `  - ${issue.path.map(String).join('.')}: ${issue.message}`,
  );
  throw new InvalidEnvError(
    [
      'Configuração inválida. Corrija estas variáveis de ambiente (veja .env.example):',
      ...problems,
    ].join('\n'),
  );
}
