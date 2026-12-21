export const FLOOR_KINDS = [
  'wood',
  'carpet-blue',
  'carpet-gray',
  'tile-white',
  'concrete',
] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];

export const WALL_KINDS = ['plaster', 'glass', 'brick'] as const;
export type WallKind = (typeof WALL_KINDS)[number];

export const FURNITURE_KINDS = [
  'desk',
  'desk-pc',
  'chair',
  'office-chair',
  'sofa',
  'armchair',
  'meeting-table',
  'coffee-table',
  'reception-desk',
  'bookshelf',
  'plant',
  'lamp',
  'coffee-machine',
  'whiteboard',
  'tv-screen',
  'rug',
] as const;
export type FurnitureKind = (typeof FURNITURE_KINDS)[number];

export interface FurnitureSpec {
  /** Nome exibido na interface (pt-BR). */
  label: string;
  /** Tamanho em tiles na rotação 0. Rotações 1 e 3 trocam w e h. */
  size: { w: number; h: number };
  /** Se impede a passagem. */
  blocking: boolean;
  /** Se o avatar senta ao parar em cima. */
  seat: boolean;
}

export const FURNITURE_CATALOG: Record<FurnitureKind, FurnitureSpec> = {
  desk: { label: 'Mesa', size: { w: 2, h: 1 }, blocking: true, seat: false },
  'desk-pc': { label: 'Mesa com computador', size: { w: 2, h: 1 }, blocking: true, seat: false },
  chair: { label: 'Cadeira', size: { w: 1, h: 1 }, blocking: false, seat: true },
  'office-chair': {
    label: 'Cadeira de escritório',
    size: { w: 1, h: 1 },
    blocking: false,
    seat: true,
  },
  sofa: { label: 'Sofá', size: { w: 2, h: 1 }, blocking: false, seat: true },
  armchair: { label: 'Poltrona', size: { w: 1, h: 1 }, blocking: false, seat: true },
  'meeting-table': { label: 'Mesa de reunião', size: { w: 3, h: 2 }, blocking: true, seat: false },
  'coffee-table': { label: 'Mesa de centro', size: { w: 2, h: 1 }, blocking: true, seat: false },
  'reception-desk': {
    label: 'Balcão de recepção',
    size: { w: 3, h: 1 },
    blocking: true,
    seat: false,
  },
  bookshelf: { label: 'Estante', size: { w: 2, h: 1 }, blocking: true, seat: false },
  plant: { label: 'Planta', size: { w: 1, h: 1 }, blocking: true, seat: false },
  lamp: { label: 'Luminária', size: { w: 1, h: 1 }, blocking: true, seat: false },
  'coffee-machine': { label: 'Máquina de café', size: { w: 1, h: 1 }, blocking: true, seat: false },
  whiteboard: { label: 'Quadro branco', size: { w: 2, h: 1 }, blocking: true, seat: false },
  'tv-screen': { label: 'Tela de TV', size: { w: 2, h: 1 }, blocking: true, seat: false },
  rug: { label: 'Tapete', size: { w: 3, h: 2 }, blocking: false, seat: false },
};

export const FLOOR_LABELS: Record<FloorKind, string> = {
  wood: 'Madeira',
  'carpet-blue': 'Carpete azul',
  'carpet-gray': 'Carpete cinza',
  'tile-white': 'Piso branco',
  concrete: 'Cimento',
};

export const WALL_LABELS: Record<WallKind, string> = {
  plaster: 'Parede lisa',
  glass: 'Vidro',
  brick: 'Tijolo',
};
