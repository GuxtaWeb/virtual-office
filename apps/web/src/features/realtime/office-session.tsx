'use client';

import type {
  MediaState,
  MoveState,
  OfficeSnapshot,
  PlayerState,
  ServerToClientEvents,
  TilePos,
} from '@vo/shared';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { ApiError, expireSession, getAccessToken, refreshSession } from '@/lib/api';
import { connectOfficeSocket, type OfficeSocket } from '@/lib/socket';
import { OfficeSessionStore, type OfficeSessionDeps } from './office-session-store';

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

const NOT_READY = 'Você ainda não está no escritório. Aguarde a conexão.';

/** Sessão parada: o estado antes de conectar (e a base das sessões falsas dos testes). */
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

const defaultDeps: OfficeSessionDeps = {
  connect: connectOfficeSocket,
  refreshSession,
  getAccessToken,
  expireSession,
};

const IDLE_SESSION = createIdleOfficeSession();
const getIdleSession = () => IDLE_SESSION;

/**
 * Sessão real do escritório: conecta o socket (`connectOfficeSocket`), faz `office:join`,
 * reconecta refazendo o join, renova o token antes de vencer e mantém o estado vivo
 * (`OfficeSessionStore`). Trocar de `officeId` cria uma sessão nova.
 */
export function OfficeSessionProvider({ officeId, children }: OfficeSessionProviderProps) {
  const [store, setStore] = useState(() => new OfficeSessionStore(officeId, defaultDeps));
  const [storeOfficeId, setStoreOfficeId] = useState(officeId);
  if (storeOfficeId !== officeId) {
    setStoreOfficeId(officeId);
    setStore(new OfficeSessionStore(officeId, defaultDeps));
  }

  useEffect(() => {
    store.start();
    return () => store.stop();
  }, [store]);

  const session = useSyncExternalStore(store.subscribe, store.getSession, getIdleSession);
  return <OfficeSessionContextProvider value={session}>{children}</OfficeSessionContextProvider>;
}
