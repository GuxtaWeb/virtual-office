import { z } from 'zod';
import type { AvatarAppearance } from './avatar.js';
import type { Ack } from './errors.js';
import { tilePosSchema, zoneIdSchema, type OfficeMapData } from './map.js';
import type { TilePos } from './iso.js';
import type { MoveState } from './movement.js';
import { chatSendInputSchema, type ChatMessageDto, type ChatSendInput } from './schemas/chat.js';
import { mediaStateSchema, type MediaState } from './schemas/media.js';
import type { OfficeRole } from './schemas/office.js';

/** Estado de um jogador como os clientes o veem. */
export interface PlayerState {
  userId: string;
  displayName: string;
  avatar: AvatarAppearance;
  role: OfficeRole;
  move: MoveState;
  /** `false` durante a tolerância de reconexão (30 s). */
  connected: boolean;
  media: MediaState;
}

/** Tudo que o cliente precisa ao entrar num escritório (resposta de `office:join`). */
export interface OfficeSnapshot {
  office: { id: string; name: string };
  mapVersion: number;
  map: OfficeMapData;
  selfUserId: string;
  players: PlayerState[];
  lockedZoneIds: string[];
  /** Relógio do servidor (ms epoch). Cliente: `offset = serverTime − Date.now()`. */
  serverTime: number;
}

/** Callback de ack de um evento Socket.IO. */
export type AckFn<T> = (response: Ack<T>) => void;
type Empty = Record<string, never>;

export interface OfficeJoinInput {
  officeId: string;
}
export interface PlayerMoveInput {
  to: TilePos;
}
export interface ZoneLockInput {
  zoneId: string;
  locked: boolean;
}

/** Eventos cliente → servidor. Todos respondem por ack com `Ack<T>`. */
export interface ClientToServerEvents {
  'office:join': (payload: OfficeJoinInput, ack: AckFn<OfficeSnapshot>) => void;
  'office:leave': (payload: Empty, ack: AckFn<null>) => void;
  'player:move': (payload: PlayerMoveInput, ack: AckFn<{ move: MoveState }>) => void;
  'chat:send': (payload: ChatSendInput, ack: AckFn<ChatMessageDto>) => void;
  /** Fase 2 (Multiplayer): só quem está dentro de uma zona PRIVATE tranca ou destranca. */
  'zone:lock': (payload: ZoneLockInput, ack: AckFn<{ zoneId: string; locked: boolean }>) => void;
  /** Fase 2 (Multiplayer: grava em `PlayerState.media` e emite `player:media`); a Voz e o Vídeo usam na Fase 3. */
  'media:state': (payload: MediaState, ack: AckFn<null>) => void;
}

/** Eventos servidor → cliente. */
export interface ServerToClientEvents {
  'player:joined': (payload: PlayerState) => void;
  'player:left': (payload: { userId: string }) => void;
  'player:moved': (payload: { userId: string; move: MoveState }) => void;
  'player:presence': (payload: { userId: string; connected: boolean }) => void;
  'player:updated': (payload: {
    userId: string;
    displayName: string;
    avatar: AvatarAppearance;
    role: OfficeRole;
  }) => void;
  'chat:message': (payload: ChatMessageDto) => void;
  /** A mesma conta entrou no escritório por outro socket; este foi desligado. */
  'session:replaced': (payload: Empty) => void;
  /** Fase 2 (Multiplayer); a Voz e o Vídeo usam na Fase 3. */
  'player:media': (payload: { userId: string } & MediaState) => void;
  /** Fase 2 (Multiplayer). `byUserId` é `null` quando a tranca se desfaz sozinha. */
  'zone:locked': (payload: { zoneId: string; locked: boolean; byUserId: string | null }) => void;
  /** Alguém salvou o mapa. Quem ficou em lugar impossível recebe `player:moved` logo depois. */
  'office:map-updated': (payload: { mapVersion: number; map: OfficeMapData }) => void;
  /** Só para quem deixou de ser membro: o socket já saiu das salas do escritório. */
  'office:removed': (payload: Empty) => void;
}

export type InterServerEvents = Record<string, never>;

export interface SocketData {
  user: { userId: string; email: string };
  /** Escritório em que o socket entrou com `office:join`. */
  officeId: string | null;
}

/** Mensagem do `connect_error` quando o token falta, é inválido ou expirou. */
export const SOCKET_AUTH_ERROR = 'UNAUTHORIZED';

/** Schema de validação de cada payload cliente → servidor. */
export const clientEventSchemas = {
  'office:join': z.object({ officeId: z.string().min(1).max(64) }),
  'office:leave': z.object({}),
  'player:move': z.object({ to: tilePosSchema }),
  'chat:send': chatSendInputSchema,
  'zone:lock': z.object({ zoneId: zoneIdSchema, locked: z.boolean() }),
  'media:state': mediaStateSchema,
} satisfies Record<keyof ClientToServerEvents, z.ZodType>;

/** Tipo dos dados do ack (`T` de `Ack<T>`) de um evento cliente → servidor. */
export type AckData<E extends keyof ClientToServerEvents> =
  Parameters<ClientToServerEvents[E]>[1] extends AckFn<infer T> ? T : never;
