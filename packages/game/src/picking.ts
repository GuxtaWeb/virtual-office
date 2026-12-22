import { screenToTile, type Point, type TilePos } from '@vo/shared';
import type { Pixels } from './pixels';
import type { PlanSprite } from './scene-plan';
import type { OfficeGameOptions } from './types';

/**
 * Hit test do clique, sem Phaser. Ordem: o que está desenhado por cima ganha
 * (avatares, se houver `onPlayerClick`, e recortes de parede ou móvel, pela
 * máscara de alfa), e o chão fica por último. Um recorte vale o tile dele: a
 * parte alta de uma estante aponta para a estante, não para o chão atrás.
 */

/** Silhueta clicável do avatar em relação aos pés (frame 32×64, âncora 16,60). */
export const PLAYER_HIT = { left: -9, right: 9, top: -50, bottom: 1 } as const;
const ALPHA_HIT = 128;
const CELL = 64;

export interface PlayerHitBox {
  userId: string;
  /** Pés do avatar em pixels de mundo. */
  x: number;
  y: number;
  depth: number;
}

export type PickResult =
  { kind: 'player'; userId: string } | { kind: 'tile'; tile: TilePos } | null;

interface Entry {
  index: number;
  sprite: PlanSprite;
  pixels: Pixels;
}

/** Índice espacial dos recortes que recebem clique. */
export class SpritePicker {
  private readonly cells = new Map<string, Entry[]>();

  constructor(sprites: readonly PlanSprite[], frames: ReadonlyMap<string, Pixels>) {
    sprites.forEach((sprite, index) => {
      if (!sprite.pickable) return;
      const pixels = frames.get(sprite.frame);
      if (!pixels) return;
      const entry = { index, sprite, pixels };
      const c0 = Math.floor(sprite.x / CELL);
      const c1 = Math.floor((sprite.x + pixels.width - 1) / CELL);
      const r0 = Math.floor(sprite.y / CELL);
      const r1 = Math.floor((sprite.y + pixels.height - 1) / CELL);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const key = `${c},${r}`;
          const list = this.cells.get(key);
          if (list) list.push(entry);
          else this.cells.set(key, [entry]);
        }
      }
    });
  }

  /** Recorte mais à frente cujo pixel opaco está em `p`. */
  hit(
    p: Point,
    isFaded?: (index: number) => boolean,
  ): { index: number; sprite: PlanSprite } | null {
    const list = this.cells.get(`${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`);
    if (!list) return null;
    let best: Entry | null = null;
    for (const e of list) {
      const lx = Math.floor(p.x - e.sprite.x);
      const ly = Math.floor(p.y - e.sprite.y);
      if (lx < 0 || ly < 0 || lx >= e.pixels.width || ly >= e.pixels.height) continue;
      if (e.pixels.data[(ly * e.pixels.width + lx) * 4 + 3]! < ALPHA_HIT) continue;
      if (isFaded?.(e.index)) continue;
      // Empate de profundidade: o que veio depois na lista é desenhado por cima.
      if (
        !best ||
        e.sprite.depth > best.sprite.depth ||
        (e.sprite.depth === best.sprite.depth && e.index > best.index)
      ) {
        best = e;
      }
    }
    return best ? { index: best.index, sprite: best.sprite } : null;
  }
}

export interface PickInput {
  picker: SpritePicker;
  map: { width: number; height: number };
  world: Point;
  /** Avatares clicáveis (passe `[]` quando não há `onPlayerClick`). */
  players: readonly PlayerHitBox[];
  isFaded?: (index: number) => boolean;
}

export function pickAt(input: PickInput): PickResult {
  const { world: p } = input;
  let player: PlayerHitBox | null = null;
  for (const pl of input.players) {
    const inside =
      p.x >= pl.x + PLAYER_HIT.left &&
      p.x < pl.x + PLAYER_HIT.right &&
      p.y >= pl.y + PLAYER_HIT.top &&
      p.y < pl.y + PLAYER_HIT.bottom;
    if (inside && (!player || pl.depth >= player.depth)) player = pl;
  }
  const sprite = input.picker.hit(p, input.isFaded);
  if (player && (!sprite || player.depth > sprite.sprite.depth)) {
    return { kind: 'player', userId: player.userId };
  }
  if (sprite) return { kind: 'tile', tile: { ...sprite.sprite.tile } };
  const tile = screenToTile(p);
  const { width, height } = input.map;
  if (tile.x < 0 || tile.y < 0 || tile.x >= width || tile.y >= height) return null;
  return { kind: 'tile', tile };
}

/** Entrega o clique a quem usa o motor. Erro no callback é registrado e não trava o input. */
export function routeClick(
  pick: PickResult,
  opts: Pick<OfficeGameOptions, 'onTileClick' | 'onPlayerClick'>,
): void {
  if (!pick) return;
  try {
    if (pick.kind === 'player') opts.onPlayerClick?.(pick.userId);
    else opts.onTileClick?.(pick.tile);
  } catch (err) {
    console.error('[@vo/game] erro no callback de clique', err);
  }
}
