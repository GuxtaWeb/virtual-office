'use client';

import type {
  MediaState,
  MoveState,
  OfficeSnapshot,
  PlayerState,
  ServerToClientEvents,
  TilePos,
} from '@vo/shared';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import type { OfficeSocket } from '@/lib/socket';

/**
 * Contrato da sessão de um escritório no cliente (plano da Fase 2, "Pontos de
 * integração"; docs/EVENTS.md §1.1). Dono: Multiplayer (F2-MP-03). Chat, HUD,
 * Voz e Vídeo só consomem via `useOfficeSession()`. Mudar esta interface é
 * mudança de contrato: peça ao Coordenador.
 */
export type OfficeSessionStatus = 'connecting' | 'joined' | 'reconnecting' | 'replaced' | 'error';

export interface OfficeSession {
  status: OfficeSessionStatus;
  error: ApiError | null;
  /** Último snapshot (mapa, escritório), ou `null` antes do primeiro join. */
  snapshot: OfficeSnapshot | null;
  /** Estado vivo dos jogadores, por `userId`. */
  players: ReadonlyMap<string, PlayerState>;
  selfUserId: string | null;
  /** Zona onde o próprio avatar está agora (muda a cada tile), ou `null`. */
  selfZoneId: string | null;
  lockedZoneIds: ReadonlySet<string>;
  /** `Date.now()` + offset do relógio do servidor. */
  serverNow(): number;
  /** Rejeita com `ApiError` (`PATH_NOT_FOUND`, `ZONE_LOCKED`, `RATE_LIMITED`...). */
  move(to: TilePos): Promise<MoveState>;
  /** Rejeita com `ApiError` (`NOT_IN_ZONE`, `FORBIDDEN`). */
  setZoneLock(zoneId: string, locked: boolean): Promise<void>;
  /** Microfone, câmera e tela; a Voz e o Vídeo chamam na Fase 3. */
  setMediaState(state: MediaState): Promise<void>;
  socket: OfficeSocket | null;
  /** Assina um evento servidor → cliente; devolve a função que cancela. */
  on<E extends keyof ServerToClientEvents>(event: E, handler: ServerToClientEvents[E]): () => void;
}

const OfficeSessionContext = createContext<OfficeSession | null>(null);

/** Provider cru do contexto. Uso normal: `OfficeSessionProvider`; em testes: `FakeOfficeSessionProvider`. */
export const OfficeSessionContextProvider = OfficeSessionContext.Provider;

export function useOfficeSession(): OfficeSession {
  const session = useContext(OfficeSessionContext);
  if (!session) {
    throw new Error('useOfficeSession precisa estar dentro de <OfficeSessionProvider>.');
  }
  return session;
}

const NOT_READY = 'A sessão do escritório ainda não foi implementada (F2-MP-03).';

/** Sessão parada: o estado inicial e o stub até o Multiplayer entregar a real. */
export function createIdleOfficeSession(overrides: Partial<OfficeSession> = {}): OfficeSession {
  const notReady = () => Promise.reject(new ApiError(0, 'INTERNAL', NOT_READY));
  return {
    status: 'connecting',
    error: null,
    snapshot: null,
    players: new Map(),
    selfUserId: null,
    selfZoneId: null,
    lockedZoneIds: new Set(),
    serverNow: () => Date.now(),
    move: notReady,
    setZoneLock: notReady,
    setMediaState: notReady,
    socket: null,
    on: () => () => {},
    ...overrides,
  };
}

interface OfficeSessionProviderProps {
  officeId: string;
  children: ReactNode;
}

/**
 * STUB do Coordenador. O Multiplayer substitui por: conectar o socket
 * (`connectOfficeSocket`), `office:join`, reconexão, refresh do token,
 * offset de relógio, `selfZoneId` e os métodos acima.
 */
export function OfficeSessionProvider({ officeId, children }: OfficeSessionProviderProps) {
  const session = useMemo(() => {
    void officeId;
    return createIdleOfficeSession();
  }, [officeId]);
  return <OfficeSessionContextProvider value={session}>{children}</OfficeSessionContextProvider>;
}
