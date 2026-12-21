'use client';

import type { ReactNode } from 'react';
import {
  createIdleOfficeSession,
  OfficeSessionContextProvider,
  type OfficeSession,
} from './office-session';

/**
 * Para testes de quem consome a sessão (Chat, HUD, Voz, Vídeo): uma sessão
 * falsa com o formato do contrato. Contrato do Coordenador: o Multiplayer
 * mantém estes helpers funcionando.
 */
export function createFakeOfficeSession(overrides: Partial<OfficeSession> = {}): OfficeSession {
  return createIdleOfficeSession({ status: 'joined', ...overrides });
}

export function FakeOfficeSessionProvider({
  session,
  children,
}: {
  session: OfficeSession;
  children: ReactNode;
}) {
  return <OfficeSessionContextProvider value={session}>{children}</OfficeSessionContextProvider>;
}
