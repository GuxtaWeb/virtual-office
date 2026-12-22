import {
  TILE_HEIGHT,
  TILE_WIDTH,
  type FloorKind,
  type FurnitureKind,
  type WallKind,
} from '@vo/shared';
import { pixelsToCanvas } from './canvas';
import { insideDiamond, renderFloorTile, tileLocal } from './floor-art';
import { renderFurniture } from './furniture-art';
import { sidesKey, type Side } from './map-editor-scene';
import { createPixels, type Pixels } from './pixels';
import { renderWall } from './wall-art';

/** Arte que só o editor usa: as células coloridas sobre o chão e as miniaturas das paletas. */

const ON = [false, true];

/** Os 16 quadros de célula: cada combinação de lados marcados. */
export const CELL_FRAMES: readonly string[] = ON.flatMap((NE) =>
  ON.flatMap((SE) => ON.flatMap((SW) => ON.map((NW) => sidesKey({ NE, SE, SW, NW })))),
);

export const cellFrame = sidesKey;

const CELL_FILL = 84;
const CELL_EDGE = 245;
/** Espessura do lado marcado, em tiles (2 px). */
const EDGE = 2 / 32;

/** Losango branco do tamanho do tile, com um preenchimento leve: a cor vem do `tint` do Phaser. */
export function renderCell(frame: string): Pixels {
  const sides = new Set(frame.split(' ') as Side[]);
  const out = createPixels(TILE_WIDTH, TILE_HEIGHT);
  for (let py = 0; py < TILE_HEIGHT; py++) {
    for (let px = 0; px < TILE_WIDTH; px++) {
      if (!insideDiamond(px, py)) continue;
      const { fx, fy } = tileLocal(px, py);
      const edge =
        (sides.has('NE') && fy < EDGE - 0.5) ||
        (sides.has('SE') && fx > 0.5 - EDGE) ||
        (sides.has('SW') && fy > 0.5 - EDGE) ||
        (sides.has('NW') && fx < EDGE - 0.5);
      out.data.set([255, 255, 255, edge ? CELL_EDGE : CELL_FILL], (py * TILE_WIDTH + px) * 4);
    }
  }
  return out;
}

export type PaletteItem =
  | { layer: 'floor'; kind: FloorKind }
  | { layer: 'wall'; kind: WallKind }
  | { layer: 'furniture'; kind: FurnitureKind };

/** Um item da paleta como aparece no mapa: um tile de piso, um trecho de parede ou o móvel. */
export function thumbnail(item: PaletteItem): Pixels {
  switch (item.layer) {
    case 'floor':
      return renderFloorTile(item.kind, 0);
    case 'wall': {
      const { kind } = item;
      // Como no meio de uma fileira: sozinho, o vidro seria só um caixilho.
      return renderWall(kind, { SE: kind, SW: null, NW: kind, NE: null }).pixels;
    }
    case 'furniture':
      return renderFurniture(item.kind, 0).pixels;
  }
}

/** A miniatura num `<canvas>` (só no navegador). */
export function renderThumbnail(item: PaletteItem): HTMLCanvasElement {
  return pixelsToCanvas(thumbnail(item));
}
