import { useEffect, useSyncExternalStore } from 'react';

/** Quantas telas cobrem o mapa inteiro agora. Só há um escritório por página. */
let covers = 0;
const listeners = new Set<() => void>();

function change(by: 1 | -1): void {
  covers += by;
  for (const notify of listeners) notify();
}

/**
 * Enquanto este componente está na tela, ele cobre o mapa inteiro: o jogo para de desenhar e deixa
 * a placa de vídeo para as câmeras.
 */
export function useStageCovered(): void {
  useEffect(() => {
    change(1);
    return () => change(-1);
  }, []);
}

/** Algo cobre o mapa inteiro agora? */
export function useIsStageCovered(): boolean {
  return useSyncExternalStore(
    (notify) => {
      listeners.add(notify);
      return () => listeners.delete(notify);
    },
    () => covers > 0,
    () => false,
  );
}
