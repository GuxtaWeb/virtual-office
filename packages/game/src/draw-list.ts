import {
  furnitureSize,
  tileToScreen,
  type FurnitureInstance,
  type OfficeMapData,
  type Point,
} from '@vo/shared';
import { DEPTH, objectDepth } from './depth';
import { boxFaces, tileDiamond, type BoxFaces } from './geometry';
import {
  FLOOR_STYLE,
  FURNITURE_STYLE,
  LAMP_SHADE,
  LOCKED_ZONE,
  MARKER_HOVER,
  MARKER_SELF,
  MONITOR,
  OUTLINE,
  PLANT_LEAVES,
  WALL_STYLE,
  shadeColor,
  tintColor,
} from './palette';

/**
 * Lista de desenho do mapa, pura e testável: o que desenhar, onde e em que
 * profundidade. O lado Phaser só transforma isso em texturas e imagens.
 */

/** Polígono preenchido (e opcionalmente contornado) em pixels. */
export interface Shape {
  points: Point[];
  fill: number;
  alpha?: number;
  stroke?: number;
  strokeAlpha?: number;
}

export interface DrawItem {
  /** `floor:x,y`, `wall:x,y` ou `furniture:<id>`. */
  id: string;
  /** `floor` = piso; `decal` = plano no chão (tapete); `object` = em pé, ordenado com os avatares. */
  layer: 'floor' | 'decal' | 'object';
  /** Itens com a mesma chave têm formas idênticas e podem dividir a textura. */
  textureKey: string;
  /** Centro do tile de origem (canto de menor x,y), em pixels de mundo. */
  origin: Point;
  depth: number;
  /** Formas relativas a `origin`. */
  shapes: Shape[];
}

export interface MapDrawList {
  /**
   * Um item por tile com piso. As texturas são por tipo e paridade (xadrez),
   * nunca uma textura do mapa inteiro: um mapa 64×64 passaria de 4096 px.
   */
  floor: DrawItem[];
  /** Paredes e móveis. */
  items: DrawItem[];
}

function boxShapes(faces: BoxFaces, color: number, alpha = 1): Shape[] {
  const outline = { stroke: OUTLINE, strokeAlpha: 0.35 * alpha };
  return [
    { points: faces.left, fill: shadeColor(color, 0.68), alpha, ...outline },
    { points: faces.right, fill: shadeColor(color, 0.84), alpha, ...outline },
    { points: faces.top, fill: tintColor(color, 0.12), alpha, ...outline },
  ];
}

/** Formas de um móvel em coordenadas locais (origem no centro do tile de canto). */
function furnitureShapes(f: FurnitureInstance): Shape[] {
  const { w, h } = furnitureSize(f.kind, f.rotation);
  const style = FURNITURE_STYLE[f.kind];
  const area = { x: 0, y: 0, w, h };
  const wide = w >= h;
  let insetX = style.inset;
  let insetY = style.inset;
  if (style.thin) {
    if (wide) insetY = 0.38;
    else insetX = 0.38;
  }

  if (style.height === 0) {
    const top = boxFaces(area, { height: 0, insetX, insetY }).top;
    return [
      { points: top, fill: style.color, stroke: shadeColor(style.color, 0.7), strokeAlpha: 0.9 },
    ];
  }

  const shapes = boxShapes(boxFaces(area, { height: style.height, insetX, insetY }), style.color);
  switch (f.kind) {
    case 'desk-pc':
      shapes.push(
        ...boxShapes(
          boxFaces(area, {
            height: 11,
            insetX: wide ? 0.65 : 0.32,
            insetY: wide ? 0.32 : 0.65,
            lift: style.height,
          }),
          MONITOR,
        ),
      );
      break;
    case 'plant':
      shapes.push(
        ...boxShapes(
          boxFaces(area, { height: 14, insetX: 0.18, lift: style.height }),
          PLANT_LEAVES,
        ),
      );
      break;
    case 'lamp':
      shapes.push(
        ...boxShapes(
          boxFaces(area, { height: 9, insetX: 0.26, lift: style.height - 2 }),
          LAMP_SHADE,
        ),
      );
      break;
    default:
      break;
  }
  return shapes;
}

function wallShapes(kind: keyof typeof WALL_STYLE): Shape[] {
  const s = WALL_STYLE[kind];
  const faces = boxFaces({ x: 0, y: 0, w: 1, h: 1 }, { height: s.height });
  const outline = { stroke: OUTLINE, strokeAlpha: 0.25 * s.alpha };
  return [
    { points: faces.left, fill: s.left, alpha: s.alpha, ...outline },
    { points: faces.right, fill: s.right, alpha: s.alpha, ...outline },
    { points: faces.top, fill: s.top, alpha: s.alpha, ...outline },
  ];
}

export function buildMapDrawList(map: OfficeMapData): MapDrawList {
  const floor: DrawItem[] = [];
  const items: DrawItem[] = [];

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.floor[y * map.width + x];
      if (!kind) continue;
      const s = FLOOR_STYLE[kind];
      const even = (x + y) % 2 === 0;
      floor.push({
        id: `floor:${x},${y}`,
        layer: 'floor',
        textureKey: `floor:${kind}:${even ? 'a' : 'b'}`,
        origin: tileToScreen({ x, y }),
        depth: DEPTH.floor,
        shapes: [
          {
            points: tileDiamond({ x: 0, y: 0 }),
            fill: even ? s.fill : s.alt,
            stroke: s.edge,
            strokeAlpha: 0.55,
          },
        ],
      });
    }
  }

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const kind = map.walls[y * map.width + x];
      if (!kind) continue;
      const tile = { x, y };
      items.push({
        id: `wall:${x},${y}`,
        layer: 'object',
        textureKey: `wall:${kind}`,
        origin: tileToScreen(tile),
        depth: objectDepth(tile),
        shapes: wallShapes(kind),
      });
    }
  }

  for (const f of map.furniture) {
    const { w, h } = furnitureSize(f.kind, f.rotation);
    const decal = FURNITURE_STYLE[f.kind].height === 0;
    items.push({
      id: `furniture:${f.id}`,
      layer: decal ? 'decal' : 'object',
      textureKey: `furniture:${f.kind}:${w}x${h}`,
      origin: tileToScreen({ x: f.x, y: f.y }),
      depth: decal ? DEPTH.decal : objectDepth({ x: f.x + w - 1, y: f.y + h - 1 }),
      shapes: furnitureShapes(f),
    });
  }

  return { floor, items };
}

/** Destaque das zonas pedidas (ex.: salas trancadas), em pixels de mundo. */
export function zoneOverlayShapes(map: OfficeMapData, zoneIds: Iterable<string>): Shape[] {
  const ids = new Set(zoneIds);
  const shapes: Shape[] = [];
  if (ids.size === 0) return shapes;
  for (const zone of map.zones) {
    if (!ids.has(zone.id)) continue;
    for (const i of zone.tiles) {
      const tile = { x: i % map.width, y: Math.floor(i / map.width) };
      shapes.push({
        points: tileDiamond(tile, 0.04),
        fill: LOCKED_ZONE,
        alpha: 0.28,
        stroke: LOCKED_ZONE,
        strokeAlpha: 0.5,
      });
    }
  }
  return shapes;
}

/** Marcador de tile em coordenadas locais (origem no centro do tile). */
export function tileMarkerShapes(kind: 'hover' | 'self'): Shape[] {
  if (kind === 'hover') {
    return [
      {
        points: tileDiamond({ x: 0, y: 0 }, 0.03),
        fill: MARKER_HOVER,
        alpha: 0.18,
        stroke: MARKER_HOVER,
        strokeAlpha: 0.95,
      },
    ];
  }
  return [
    {
      points: tileDiamond({ x: 0, y: 0 }, 0.16),
      fill: MARKER_SELF,
      alpha: 0.16,
      stroke: MARKER_SELF,
      strokeAlpha: 0.85,
    },
  ];
}
