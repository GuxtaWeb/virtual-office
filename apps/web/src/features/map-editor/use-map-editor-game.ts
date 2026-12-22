import {
  createMapEditorGame,
  type MapEditorGame,
  type MapEditorGameOptions,
  type MapPointerEvent,
} from '@vo/game';
import { useEffect, useEffectEvent, useState, type RefObject } from 'react';

interface Options extends Pick<MapEditorGameOptions, 'map' | 'center'> {
  onPointer(event: MapPointerEvent): void;
  onZoomChange(zoom: number): void;
}

/**
 * Sobe o motor do editor dentro de `containerRef` e o destrói ao desmontar. `map` e `center` só
 * valem na abertura; depois, quem muda o mapa é `game.setMap`.
 */
export function useMapEditorGame(
  containerRef: RefObject<HTMLElement | null>,
  { map, center, onPointer, onZoomChange }: Options,
): { game: MapEditorGame | null; failed: boolean } {
  const [game, setGame] = useState<MapEditorGame | null>(null);
  const [failed, setFailed] = useState(false);
  const opening = useEffectEvent(() => ({ map, center }));
  const handlePointer = useEffectEvent((event: MapPointerEvent) => onPointer(event));
  const handleZoom = useEffectEvent((zoom: number) => onZoomChange(zoom));

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    let disposed = false;
    let created: MapEditorGame | null = null;
    // Uma microtask depois: a montagem que o StrictMode descarta não chega a subir o Phaser.
    queueMicrotask(() => {
      if (disposed) return;
      createMapEditorGame({
        parent,
        ...opening(),
        onPointer: (event) => handlePointer(event),
        onZoomChange: (zoom) => handleZoom(zoom),
      }).then(
        (ready) => {
          if (disposed) return ready.destroy();
          created = ready;
          setGame(ready);
        },
        (error: unknown) => {
          if (disposed) return;
          console.error('[map-editor] o motor do editor não subiu', error);
          setFailed(true);
        },
      );
    });
    return () => {
      disposed = true;
      created?.destroy();
      setGame(null);
    };
  }, [containerRef]);

  return { game, failed };
}
