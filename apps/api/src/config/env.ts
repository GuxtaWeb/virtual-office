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
const PROXY_MESSAGE = 'precisa ser um número de proxies, de 0 a 10';

/** O que vem no `.env.example`: está publicado no repositório, então em produção não protege nada. */
const PUBLISHED_VALUE = /change-me|^devkey$/;

const variables = z.object({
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
  /**
   * Quantos proxies há na frente da API (em produção, 1: o que termina o HTTPS). É deles que vem o
   * IP de quem chama, que o limite de login conta. Sem proxy, 0: o cabeçalho viria do cliente.
   */
  TRUST_PROXY: z.coerce
    .number({ error: PROXY_MESSAGE })
    .int(PROXY_MESSAGE)
    .min(0, PROXY_MESSAGE)
    .max(10, PROXY_MESSAGE)
    .default(0),
  /** Endereço do LiveKit para o navegador; vai na resposta de `POST /media/token`. */
  LIVEKIT_URL: urlVar(/^(wss?|https?)$/, 'ws://localhost:7880'),
  /** Endereço do LiveKit para a API, se ela chegar a ele por outro caminho (rede interna). */
  LIVEKIT_INTERNAL_URL: urlVar(/^(wss?|https?)$/, 'http://livekit:7880').optional(),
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

export const envSchema = variables
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    const refuse = (key: keyof typeof env, message: string) =>
      ctx.addIssue({ code: 'custom', path: [key], message });

    for (const key of ['JWT_SECRET', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const) {
      if (PUBLISHED_VALUE.test(env[key])) {
        refuse(key, 'é a de desenvolvimento, publicada no repositório: gere outra');
      }
    }
    const web = new URL(env.WEB_ORIGIN);
    if (web.protocol !== 'https:' && web.hostname !== 'localhost') {
      refuse('WEB_ORIGIN', 'precisa ser https: sem ele não há microfone nem câmera no navegador');
    }
  })
  .transform((env) => ({
    ...env,
    LIVEKIT_INTERNAL_URL: env.LIVEKIT_INTERNAL_URL ?? env.LIVEKIT_URL,
  }));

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
