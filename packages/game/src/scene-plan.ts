import {
  buildWalkGrid,
  furnitureFootprint,
  seatFacing,
  tileToScreen,
  type Direction,
  type FurnitureInstance,
  type OfficeMapData,
  type TilePos,
} from '@vo/shared';
import type { Rotation } from './art-model';
import { DEPTH, frontDepth, objectDepth } from './depth';
import { floorFrameName, floorVariant } from './floor-art';
import { isDecal, isTallFurniture, renderFurniture } from './furniture-art';
import type { Pixels } from './pixels';
import { WALL_HEIGHT, renderWall, wallArtKey, wallNeighbors } from './wall-art';

/**
 * Plano da cena, sem Phaser: o que desenhar, onde e em que profundidade.
 * Coordenadas em pixels de mundo, com o centro do tile (0, 0) na origem
 * (`tileToScreen`). O adaptador do Phaser só transforma isto em objetos.
 */

export interface FloorBob {
  tile: TilePos;
  /** Canto superior esquerdo do losango 64×32. */
  x: number;
  y: number;
  frame: string;
}

export interface PlanSprite {
  /** Quadro da arte em `frames`. */
  frame: string;
  /** Canto superior esquerdo, em pixels de mundo. */
  x: number;
  y: number;
  depth: number;
  /** Tile a que o recorte pertence. */
  tile: TilePos;
  layer: 'wall' | 'furniture' | 'decal';
  /** Id do móvel (ou `wall:x,y`). */
  owner: string;
  /** Camada da frente de assento. */
  front: boolean;
  /** Fica translúcido quando esconde o próprio avatar. */
  fadeable: boolean;
  /** Recebe clique (vale o tile do recorte). */
  pickable: boolean;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ScenePlan {
  width: number;
  height: number;
  floor: FloorBob[];
  sprites: PlanSprite[];
  frames: Map<string, Pixels>;
  /** Caminhável sem considerar zonas trancadas (`y * width + x`). */
  walkable: Uint8Array;
  /** Tile de assento → para onde olha quem senta. */
  seats: Map<number, Direction>;
  bounds: WorldBounds;
}

/** Canto de trás (x − ½, y − ½) do tile, onde fica a origem local da arte. */
function backCorner(x: number, y: number) {
  return tileToScreen({ x: x - 0.5, y: y - 0.5 });
}

/** Recortes de um móvel no lugar dele. A arte usada vai para `frames`. */
export function furnitureSprites(f: FurnitureInstance, frames: Map<string, Pixels>): PlanSprite[] {
  const rotation = (((f.rotation % 4) + 4) % 4) as Rotation;
  const art = renderFurniture(f.kind, rotation);
  const key = `furn:${f.kind}:${rotation}`;
  const origin = backCorner(f.x, f.y);
  const decal = isDecal(f.kind);
  if (decal) {
    const frame = `${key}:all`;
    frames.set(frame, art.pixels);
    return [
      {
        frame,
        x: origin.x + art.offsetX,
        y: origin.y + art.offsetY,
        depth: DEPTH.decal,
        tile: { x: f.x, y: f.y },
        layer: 'decal',
        owner: f.id,
        front: false,
        fadeable: false,
        pickable: false,
      },
    ];
  }
  const tall = isTallFurniture(f.kind);
  return art.slices.map((s) => {
    const frame = `${key}:${s.dx},${s.dy}:${s.front ? 'f' : 'b'}`;
    frames.set(frame, s.pixels);
    const tile = { x: f.x + s.dx, y: f.y + s.dy };
    return {
      frame,
      x: origin.x + s.offsetX,
      y: origin.y + s.offsetY,
      depth: s.front ? frontDepth(tile) : objectDepth(tile),
      tile,
      layer: 'furniture',
      owner: f.id,
      front: s.front,
      fadeable: tall,
      pickable: true,
    };
  });
}

/** Recorte da parede do tile, ou `null` se não há parede. A arte usada vai para `frames`. */
export function wallSprite(
  map: OfficeMapData,
  x: number,
  y: number,
  frames: Map<string, Pixels>,
): PlanSprite | null {
  const kind = map.walls[y * map.width + x];
  if (kind == null) return null;
  const n = wallNeighbors(map, x, y);
  const frame = wallArtKey(kind, n);
  const s = renderWall(kind, n).slices[0]!;
  frames.set(frame, s.pixels);
  const origin = backCorner(x, y);
  return {
    frame,
    x: origin.x + s.offsetX,
    y: origin.y + s.offsetY,
    depth: objectDepth({ x, y }),
    tile: { x, y },
    layer: 'wall',
    owner: `wall:${x},${y}`,
    front: false,
    fadeable: true,
    pickable: true,
  };
}

/** Área do mundo ocupada por um mapa deste tamanho, com paredes na borda de trás. */
export function mapBounds({ width, height }: { width: number; height: number }): WorldBounds {
  return {
    minX: tileToScreen({ x: -0.5, y: height - 0.5 }).x,
    maxX: tileToScreen({ x: width - 0.5, y: -0.5 }).x,
    minY: tileToScreen({ x: -0.5, y: -0.5 }).y - WALL_HEIGHT,
    maxY: tileToScreen({ x: width - 0.5, y: height - 0.5 }).y,
  };
}

export function buildScenePlan(map: OfficeMapData): ScenePlan {
  const { width, height } = map;
  const floor: FloorBob[] = [];
  const sprites: PlanSprite[] = [];
  const frames = new Map<string, Pixels>();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const kind = map.floor[y * width + x];
      if (kind == null) continue;
      const c = tileToScreen({ x, y });
      floor.push({
        tile: { x, y },
        x: c.x - 32,
        y: c.y - 16,
        frame: floorFrameName(kind, floorVariant(x, y)),
      });
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const wall = wallSprite(map, x, y, frames);
      if (wall) sprites.push(wall);
    }
  }

  const seats = new Map<number, Direction>();
  for (const f of map.furniture) {
    sprites.push(...furnitureSprites(f, frames));
    const facing = seatFacing(f.kind, f.rotation);
    if (facing) {
      for (const t of furnitureFootprint(f)) {
        if (t.x < width && t.y < height) seats.set(t.y * width + t.x, facing);
      }
    }
  }

  // Ordem estável por profundidade: o Phaser também ordena de forma estável.
  sprites.sort((a, b) => a.depth - b.depth);

  const bounds = mapBounds(map);
  for (const s of sprites) {
    const p = frames.get(s.frame)!;
    bounds.minX = Math.min(bounds.minX, s.x);
    bounds.minY = Math.min(bounds.minY, s.y);
    bounds.maxX = Math.max(bounds.maxX, s.x + p.width);
    bounds.maxY = Math.max(bounds.maxY, s.y + p.height);
  }

  return {
    width,
    height,
    floor,
    sprites,
    frames,
    walkable: buildWalkGrid(map).walkable,
    seats,
    bounds,
  };
}
