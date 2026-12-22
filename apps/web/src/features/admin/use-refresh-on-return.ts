'use client';

import { useEffect } from 'react';

/** Voltar para a aba dispara `focus` e `visibilitychange` juntos: vale por um. */
const MIN_INTERVAL_MS = 1_000;

/**
 * Chama `refresh` quando a pessoa volta para a janela: quem mandou o link do convite vê, ao
 * voltar, quem já entrou. `refresh` precisa ser estável (`useCallback`).
 */
export function useRefreshOnReturn(refresh: () => void): void {
  useEffect(() => {
    let last = -Infinity;
    const run = () => {
      if (document.visibilityState === 'hidden') return;
      const now = performance.now();
      if (now - last < MIN_INTERVAL_MS) return;
      last = now;
      refresh();
    };
    window.addEventListener('focus', run);
    document.addEventListener('visibilitychange', run);
    return () => {
      window.removeEventListener('focus', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [refresh]);
}
