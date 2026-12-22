'use client';

import { useState, type ReactNode } from 'react';
import { createIdleOfficeMedia, OfficeMediaContextProvider } from './office-media';

/**
 * Stub do Coordenador (pontos de integração da Fase 3): nada conecta. A Voz (F3-VO-02) troca pela
 * conexão com o LiveKit. Fica dentro do `OfficeSessionProvider`.
 */
export function OfficeMediaProvider({ children }: { children: ReactNode }) {
  const [media] = useState(() => createIdleOfficeMedia());
  return <OfficeMediaContextProvider value={media}>{children}</OfficeMediaContextProvider>;
}
