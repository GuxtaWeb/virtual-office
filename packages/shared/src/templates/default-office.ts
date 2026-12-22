import type { FloorKind, FurnitureKind, WallKind } from '../catalog.js';
import type { FurnitureInstance, OfficeMapData, ZoneDef } from '../map.js';

const W = 32;
const H = 24;

/**
 * Escritório-modelo de 32×24 que todo escritório novo recebe.
 *
 * Planta vista de cima (x → direita, y → baixo):
 * - paredes de fundo em y = 0 e x = 0;
 * - área de trabalho (x 1–22, y 1–13) com 3 fileiras de mesas;
 * - Sala Aurora (x 24–31, y 1–6) e Sala Boreal (x 24–31, y 8–13), privadas,
 *   com parede de vidro em x = 23 e uma porta cada (23,4) e (23,11);
 * - lounge (x 1–12, y 14–23) e recepção (x 13–31, y 14–23) com o spawn.
 *
 * Assentos: rotação 0 olha para −y, 1 para −x, 2 para +y e 3 para +x (`seatFacing`).
 */
export function createDefaultOfficeMap(): OfficeMapData {
  const floor: (FloorKind | null)[] = new Array<FloorKind | null>(W * H).fill('concrete');
  const walls: (WallKind | null)[] = new Array<WallKind | null>(W * H).fill(null);
  const furniture: FurnitureInstance[] = [];
  const idx = (x: number, y: number) => y * W + x;

  const paintFloor = (x0: number, y0: number, x1: number, y1: number, kind: FloorKind) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) floor[idx(x, y)] = kind;
  };
  const wallRow = (y: number, x0: number, x1: number, kind: WallKind) => {
    for (let x = x0; x <= x1; x++) walls[idx(x, y)] = kind;
  };
  const wallCol = (x: number, y0: number, y1: number, kind: WallKind) => {
    for (let y = y0; y <= y1; y++) walls[idx(x, y)] = kind;
  };
  const door = (x: number, y: number) => {
    walls[idx(x, y)] = null;
    floor[idx(x, y)] = 'wood';
  };
  let nextId = 0;
  const place = (kind: FurnitureKind, x: number, y: number, rotation: 0 | 1 | 2 | 3 = 0) => {
    furniture.push({ id: `f${++nextId}`, kind, x, y, rotation });
  };
  const zoneTiles = (x0: number, y0: number, x1: number, y1: number) => {
    const tiles: number[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) if (walls[idx(x, y)] === null) tiles.push(idx(x, y));
    }
    return tiles;
  };

  // Pisos
  paintFloor(1, 1, 22, 13, 'carpet-blue');
  paintFloor(24, 1, 31, 6, 'wood');
  paintFloor(24, 8, 31, 13, 'wood');
  paintFloor(1, 14, 12, 23, 'wood');
  paintFloor(13, 14, 31, 23, 'tile-white');

  // Paredes
  wallRow(0, 0, W - 1, 'plaster');
  wallCol(0, 1, 13, 'plaster');
  wallCol(0, 14, H - 1, 'brick');
  wallCol(23, 1, 14, 'glass');
  wallRow(7, 24, W - 1, 'plaster');
  wallRow(14, 24, W - 1, 'glass');
  door(23, 4);
  door(23, 11);

  // Área de trabalho: 3 fileiras de 5 mesas, 2 cadeiras por mesa.
  for (const y of [3, 7, 11]) {
    for (const x of [2, 6, 10, 14, 18]) {
      place('desk-pc', x, y);
      place('office-chair', x, y + 1);
      place('office-chair', x + 1, y + 1);
    }
  }
  place('plant', 1, 1);
  place('bookshelf', 3, 1);
  place('whiteboard', 9, 1);
  place('bookshelf', 13, 1);
  place('bookshelf', 16, 1);
  place('lamp', 20, 1);
  place('plant', 22, 1);
  place('plant', 22, 13);

  // Sala Aurora
  place('meeting-table', 26, 3);
  for (const x of [26, 27, 28]) {
    place('chair', x, 2, 2);
    place('chair', x, 5);
  }
  place('chair', 25, 3, 3);
  place('chair', 25, 4, 3);
  place('chair', 29, 3, 1);
  place('chair', 29, 4, 1);
  place('tv-screen', 26, 1);
  place('whiteboard', 30, 1);
  place('plant', 31, 6);

  // Sala Boreal
  place('meeting-table', 26, 10);
  for (const x of [26, 27, 28]) {
    place('chair', x, 9, 2);
    place('chair', x, 12);
  }
  place('chair', 25, 10, 3);
  place('chair', 25, 11, 3);
  place('chair', 29, 10, 1);
  place('chair', 29, 11, 1);
  place('tv-screen', 26, 8);
  place('whiteboard', 30, 8);
  place('plant', 31, 13);

  // Lounge
  place('coffee-machine', 1, 15);
  place('bookshelf', 8, 14);
  place('lamp', 10, 16);
  place('sofa', 4, 16, 2);
  place('rug', 4, 17);
  place('coffee-table', 4, 18);
  place('armchair', 2, 18, 3);
  place('armchair', 7, 18, 1);
  place('sofa', 4, 20);
  place('tv-screen', 1, 19, 1);
  place('plant', 1, 22);
  place('plant', 12, 22);

  // Recepção
  place('reception-desk', 25, 17);
  place('office-chair', 26, 16, 2);
  place('plant', 24, 15);
  place('plant', 31, 15);
  place('plant', 31, 23);
  place('sofa', 15, 21);
  place('sofa', 18, 21);
  place('coffee-table', 16, 19);
  place('armchair', 14, 19, 3);

  const zones: ZoneDef[] = [
    { id: 'reception', name: 'Recepção', kind: 'OPEN', tiles: zoneTiles(13, 14, 31, 23) },
    { id: 'workspace', name: 'Área de trabalho', kind: 'OPEN', tiles: zoneTiles(1, 1, 22, 13) },
    { id: 'lounge', name: 'Lounge', kind: 'OPEN', tiles: zoneTiles(1, 14, 12, 23) },
    { id: 'meeting-a', name: 'Sala Aurora', kind: 'PRIVATE', tiles: zoneTiles(24, 1, 31, 6) },
    { id: 'meeting-b', name: 'Sala Boreal', kind: 'PRIVATE', tiles: zoneTiles(24, 8, 31, 13) },
  ];

  return {
    schemaVersion: 1,
    width: W,
    height: H,
    floor,
    walls,
    furniture,
    zones,
    spawn: { x: 27, y: 20 },
  };
}
