import { MAX_PLAYERS_PER_OFFICE, PRESENCE_GRACE_MS, type RATE_LIMITS } from '@vo/shared';

/** Token do `RealtimeStore` (Redis na API; memória nos testes). */
export const REALTIME_STORE = Symbol('REALTIME_STORE');

/** Token das `RealtimeOptions` (os testes encurtam os tempos). */
export const REALTIME_OPTIONS = Symbol('REALTIME_OPTIONS');

/** Token do `RealtimeClock` (os testes param ou adiantam o tempo). */
export const REALTIME_CLOCK = Symbol('REALTIME_CLOCK');

/**
 * Relógio do servidor para `startedAt`, amostragem de posição, tolerância e trancas
 * (docs/EVENTS.md §4.1, item 4). Na API é o `Date.now()`.
 */
export interface RealtimeClock {
  now(): number;
}

export const SYSTEM_CLOCK: RealtimeClock = Object.freeze({ now: () => Date.now() });

export interface RealtimeOptions {
  /** Lotação do escritório (conta quem está na tolerância de reconexão). */
  maxPlayers: number;
  /** Tolerância de reconexão: depois dela a presença some e a sala recebe `player:left`. */
  graceMs: number;
  /**
   * Quanto tempo depois da queda sai `player:presence { connected: false }`. Uma reconexão mais
   * rápida que isso (troca de token a cada 15 min) não aparece para ninguém (docs/EVENTS.md §12).
   */
  offlineDelayMs: number;
  /** Intervalo da varredura: presenças na tolerância e trancas de salas que esvaziaram. */
  sweepIntervalMs: number;
}

export const DEFAULT_REALTIME_OPTIONS: Readonly<RealtimeOptions> = Object.freeze({
  maxPlayers: MAX_PLAYERS_PER_OFFICE,
  graceMs: PRESENCE_GRACE_MS,
  offlineDelayMs: 3_000,
  sweepIntervalMs: 1_000,
});

/** Chaves Redis do tempo real (docs/EVENTS.md §9). */
export const realtimeKeys = {
  /** Hash userId → `PresenceRecord` (JSON). */
  presence: (officeId: string): string => `presence:${officeId}`,
  /** Hash zoneId → userId de quem trancou. */
  zoneLocks: (officeId: string): string => `zonelock:${officeId}`,
  /** Contador da janela do limite de taxa (`id` = id do socket). */
  rateLimit: (scope: keyof typeof RATE_LIMITS, id: string): string => `ratelimit:${scope}:${id}`,
} as const;
