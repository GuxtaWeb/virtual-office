import {
  FURNITURE_CATALOG,
  buildWalkGrid,
  tileToScreen,
  type Direction,
  type FurnitureInstance,
  type OfficeMapData,
  type TilePos,
} from '@vo/shared';
import type { RenderedArt, Rotation } from './art-model';
import { DEPTH, frontDepth, objectDepth } from './depth';
import { floorFrameName, floorVariant } from './floor-art';
import { isDecal, isTallFurniture, renderFurniture, seatFacing } from './furniture-art';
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

function furnitureSprites(
  f: FurnitureInstance,
  art: RenderedArt,
  key: string,
  frames: Map<string, Pixels>,
): PlanSprite[] {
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
      const kind = map.walls[y * width + x];
      if (kind == null) continue;
      const n = wallNeighbors(map, x, y);
      const art = renderWall(kind, n);
      const frame = wallArtKey(kind, n);
      frames.set(frame, art.slices[0]!.pixels);
      const origin = backCorner(x, y);
      const s = art.slices[0]!;
      sprites.push({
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
      });
    }
  }

  const seats = new Map<number, Direction>();
  for (const f of map.furniture) {
    const rotation = (((f.rotation % 4) + 4) % 4) as Rotation;
    const art = renderFurniture(f.kind, rotation);
    sprites.push(...furnitureSprites(f, art, `furn:${f.kind}:${rotation}`, frames));
    const facing = seatFacing(f.kind, rotation);
    if (facing && FURNITURE_CATALOG[f.kind].seat) {
      for (let dy = 0; dy < art.h; dy++) {
        for (let dx = 0; dx < art.w; dx++) {
          const tx = f.x + dx;
          const ty = f.y + dy;
          if (tx < width && ty < height) seats.set(ty * width + tx, facing);
        }
      }
    }
  }

  // Ordem estável por profundidade: o Phaser também ordena de forma estável.
  sprites.sort((a, b) => a.depth - b.depth);

  const left = tileToScreen({ x: -0.5, y: height - 0.5 }).x;
  const right = tileToScreen({ x: width - 0.5, y: -0.5 }).x;
  const top = tileToScreen({ x: -0.5, y: -0.5 }).y - WALL_HEIGHT;
  const bottom = tileToScreen({ x: width - 0.5, y: height - 0.5 }).y;
  const bounds = { minX: left, maxX: right, minY: top, maxY: bottom };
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
