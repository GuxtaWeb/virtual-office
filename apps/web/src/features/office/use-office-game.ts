import { createOfficeGame, type OfficeGame } from '@vo/game';
import type { TilePos } from '@vo/shared';
import { useEffect, useEffectEvent, useState, type RefObject } from 'react';

export interface UseOfficeGameOptions {
  selfUserId: string;
  onTileClick?(tile: TilePos): void;
  onPlayerClick?(userId: string): void;
}

export type OfficeGameState =
  | { status: 'loading'; game: null; error: null }
  | { status: 'ready'; game: OfficeGame; error: null }
  | { status: 'error'; game: null; error: Error };

const LOADING: OfficeGameState = { status: 'loading', game: null, error: null };

/**
 * Sobe o `OfficeGame` dentro de `containerRef` e o destrói ao desmontar.
 *
 * - Seguro no StrictMode: a montagem descartada nem chega a subir o motor, e um
 *   jogo que termina de subir depois de desmontar é destruído na hora.
 * - Os callbacks são lidos na hora do clique (`useEffectEvent`), então trocar
 *   de callback não recria o jogo. Só `selfUserId` recria.
 */
export function useOfficeGame(
  containerRef: RefObject<HTMLElement | null>,
  { selfUserId, onTileClick, onPlayerClick }: UseOfficeGameOptions,
): OfficeGameState {
  const [state, setState] = useState<OfficeGameState>(LOADING);
  const handleTileClick = useEffectEvent((tile: TilePos) => onTileClick?.(tile));
  const handlePlayerClick = useEffectEvent((userId: string) => onPlayerClick?.(userId));

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    let disposed = false;
    let game: OfficeGame | null = null;

    // No StrictMode a montagem descartada é desfeita na mesma tarefa. Começar
    // numa microtask evita subir um Phaser inteiro só para destruí-lo em seguida.
    queueMicrotask(() => {
      if (disposed) return;
      createOfficeGame({
        parent,
        selfUserId,
        onTileClick: (tile) => handleTileClick(tile),
        onPlayerClick: (userId) => handlePlayerClick(userId),
      }).then(
        (created) => {
          if (disposed) {
            created.destroy();
            return;
          }
          game = created;
          setState({ status: 'ready', game: created, error: null });
        },
        (err: unknown) => {
          if (disposed) return;
          console.error('[office] o motor do jogo não subiu', err);
          setState({
            status: 'error',
            game: null,
            error: err instanceof Error ? err : new Error(String(err)),
          });
        },
      );
    });

    return () => {
      disposed = true;
      game?.destroy();
      game = null;
      setState(LOADING);
    };
  }, [containerRef, selfUserId]);

  return state;
}
