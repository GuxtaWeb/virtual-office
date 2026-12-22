/** Tamanho de um tile isométrico em pixels (escala 1x). */
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;

/** Movimento. */
export const MOVE_SPEED_TILES_PER_SEC = 4;
export const MS_PER_TILE = 1000 / MOVE_SPEED_TILES_PER_SEC;
export const MAX_PATH_TILES = 256;

/** Presença: quanto tempo um jogador desconectado continua no escritório. */
export const PRESENCE_GRACE_MS = 30_000;
export const MAX_PLAYERS_PER_OFFICE = 50;

/** Chat. */
export const CHAT_MAX_LENGTH = 500;
export const CHAT_PAGE_SIZE = 50;

/** Voz e vídeo por proximidade (distâncias em tiles). */
export const VOICE_FULL_VOLUME_TILES = 2;
export const VOICE_SILENT_TILES = 7;
export const VOICE_SUBSCRIBE_TILES = 8;
export const VIDEO_BUBBLE_TILES = 3;

/** Autenticação. */
export const ACCESS_TOKEN_TTL_SEC = 900;
export const REFRESH_TOKEN_TTL_DAYS = 30;
export const REFRESH_COOKIE_NAME = 'vo_refresh';

/** Limites do mapa (em tiles). */
export const MAP_MIN_SIZE = 8;
export const MAP_MAX_SIZE = 64;

/** Limites de taxa: `points` ações a cada `windowMs`. */
export const RATE_LIMITS = {
  move: { points: 10, windowMs: 1_000 },
  /** Por pessoa: abrir outra conexão não zera a conta. */
  chat: { points: 5, windowMs: 5_000 },
  /** `office:join`, `zone:lock` e `media:state`, somados. */
  state: { points: 20, windowMs: 5_000 },
  login: { points: 5, windowMs: 60_000 },
  /** Todos os e-mails tentados de um endereço. Uma empresa inteira pode sair pelo mesmo. */
  loginIp: { points: 60, windowMs: 60_000 },
  register: { points: 60, windowMs: 600_000 },
} as const;
