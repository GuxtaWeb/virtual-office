'use client';

import type { ReactNode } from 'react';
import { useOfficeSession } from '@/features/realtime';
import { floatingPanel } from './ui';

/**
 * Barra de voz e vídeo, embaixo e no meio, igual no mapa e na reunião. Aparece depois de entrar no
 * escritório. `children`: `VoiceControls` (Voz) e `VideoControls` (Vídeo).
 */
export function MediaBar({ children }: { children: ReactNode }) {
  const { snapshot, status } = useOfficeSession();
  if (!snapshot || status === 'replaced' || status === 'error') return null;
  return (
    // Numa janela estreita, sai de baixo do chat aberto.
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center p-3 max-[1100px]:group-has-[[data-chat-panel]]/office:pr-86">
      <div
        role="group"
        aria-label="Voz e vídeo"
        className={`${floatingPanel} flex max-w-full items-center gap-2 px-3 py-2 empty:hidden`}
      >
        {children}
      </div>
    </div>
  );
}
