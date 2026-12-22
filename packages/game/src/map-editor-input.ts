import { screenToTile, type Point, type TilePos } from '@vo/shared';
import type { Pixels } from './pixels';
import type { PlanSprite } from './scene-plan';

/** Ponteiro e teclado do editor: regras puras usadas pelo adaptador do Phaser. */

interface Size {
  width: number;
  height: number;
}

export function screenToWorld(p: Point, view: Size, center: Point, zoom: number): Point {
  return {
    x: center.x + (p.x - view.width / 2) / zoom,
    y: center.y + (p.y - view.height / 2) / zoom,
  };
}

/** Tile do mapa sob o ponto do mundo, ou `null` fora dele. */
export function tileAt(map: Size, p: Point): TilePos | null {
  const t = screenToTile(p);
  return t.x >= 0 && t.y >= 0 && t.x < map.width && t.y < map.height ? t : null;
}

/** Distância entre amostras: menor que o lado mais curto do losango. */
const SAMPLE_PX = 6;

/**
 * Tiles do mapa por onde passa a linha que liga os pontos (em pixels de mundo), sem repetir os
 * seguidos. Num movimento rápido o navegador avisa poucos pontos; a linha não deixa buracos.
 */
export function tilesAlong(map: Size, points: readonly Point[]): TilePos[] {
  const tiles: TilePos[] = [];
  const visit = (p: Point) => {
    const t = tileAt(map, p);
    const last = tiles.at(-1);
    if (t && (t.x !== last?.x || t.y !== last.y)) tiles.push(t);
  };
  points.forEach((p, i) => {
    const from = points[i - 1];
    if (from) {
      const steps = Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / SAMPLE_PX);
      for (let s = 1; s < steps; s++) {
        const k = s / steps;
        visit({ x: from.x + (p.x - from.x) * k, y: from.y + (p.y - from.y) * k });
      }
    }
    visit(p);
  });
  return tiles;
}

/** O recorte mais à frente com um pixel opaco em `p`. */
export function pickSprite(
  sprites: Iterable<PlanSprite>,
  frames: ReadonlyMap<string, Pixels>,
  p: Point,
): PlanSprite | null {
  let best: PlanSprite | null = null;
  for (const s of sprites) {
    if (!s.pickable || p.x < s.x || p.y < s.y || (best && s.depth < best.depth)) continue;
    const art = frames.get(s.frame);
    if (!art) continue;
    const x = Math.floor(p.x - s.x);
    const y = Math.floor(p.y - s.y);
    if (x >= art.width || y >= art.height) continue;
    if (art.data[(y * art.width + x) * 4 + 3]! > 0) best = s;
  }
  return best;
}

// ------------------------------------------------------------------ setas

/** Pixels de tela por segundo. */
const PAN_SPEED = 600;

const PAN: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowRight: { x: 1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
};

/** Setas seguradas: a câmera anda enquanto a tecla está embaixo, sem depender da repetição. */
export class PanKeys {
  private readonly held = new Set<string>();

  /** `false` se a tecla não é uma seta. */
  press(code: string): boolean {
    if (!PAN[code]) return false;
    this.held.add(code);
    return true;
  }

  release(code: string): void {
    this.held.delete(code);
  }

  clear(): void {
    this.held.clear();
  }

  /** Quanto a câmera anda neste quadro, em pixels de tela, ou `null` se está parada. */
  step(dtMs: number): Point | null {
    let x = 0;
    let y = 0;
    for (const code of this.held) {
      x += PAN[code]!.x;
      y += PAN[code]!.y;
    }
    const length = Math.hypot(x, y);
    if (length === 0) return null;
    const k = (PAN_SPEED * dtMs) / 1000 / length;
    return { x: x * k, y: y * k };
  }
}

interface KeyLike {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  target: unknown;
}

/**
 * As setas são da câmera, também com o foco num botão da paleta que acabou de ser clicado. Num
 * campo de texto ou numa lista de abas, elas têm outro uso.
 */
export function shouldPan(e: KeyLike): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return false;
  if (!PAN[e.code]) return false;
  const t = e.target as {
    tagName?: string;
    isContentEditable?: boolean;
    getAttribute?: (name: string) => string | null;
  } | null;
  if (!t) return true;
  if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/i.test(t.tagName ?? '')) return false;
  return t.getAttribute?.('role') !== 'tab';
}
