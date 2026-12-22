import type { Direction, Point, TilePos } from '@vo/shared';
import type { Pixels } from './pixels';
import type { WorldBounds } from './scene-plan';

/** Câmera, zoom, teclado e oclusão: regras puras usadas pelo adaptador do Phaser. */

// ------------------------------------------------------------------ zoom

/** Zoom inteiro, para a pixel art não borrar (PROJECT §7.3). */
export const ZOOM_LEVELS = [1, 2] as const;
export const DEFAULT_ZOOM = 2;

/** Roda do mouse → um passo de zoom, com acúmulo para trackpads. */
export class WheelZoom {
  private acc = 0;
  private lastStep = -Infinity;

  constructor(
    private readonly threshold = 50,
    private readonly cooldownMs = 250,
  ) {}

  /** Novo zoom, ou `null` se não muda. `deltaY` > 0 afasta. */
  feed(deltaY: number, now: number, zoom: number): number | null {
    if (now - this.lastStep < this.cooldownMs) {
      this.acc = 0;
      return null;
    }
    this.acc += deltaY;
    if (Math.abs(this.acc) < this.threshold) return null;
    const dir = this.acc > 0 ? -1 : 1;
    this.acc = 0;
    const i = ZOOM_LEVELS.indexOf(zoom as (typeof ZOOM_LEVELS)[number]);
    const next = ZOOM_LEVELS[Math.min(ZOOM_LEVELS.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))]!;
    if (next === zoom) return null;
    this.lastStep = now;
    return next;
  }
}

// ------------------------------------------------------------------ câmera

const FOLLOW_TAU_MS = 90;
/** Mais longe que isto (px de mundo), a câmera pula em vez de deslizar. */
const FOLLOW_SNAP_PX = 600;

/** Um passo da câmera em direção ao alvo, independente da taxa de quadros. */
export function followStep(current: Point, target: Point, dtMs: number): Point {
  const dx = target.x - current.x;
  const dy = target.y - current.y;
  if (Math.hypot(dx, dy) > FOLLOW_SNAP_PX) return { x: target.x, y: target.y };
  const k = 1 - Math.exp(-Math.max(0, dtMs) / FOLLOW_TAU_MS);
  const next = { x: current.x + dx * k, y: current.y + dy * k };
  if (Math.abs(target.x - next.x) < 0.25 && Math.abs(target.y - next.y) < 0.25) {
    return { x: target.x, y: target.y };
  }
  return next;
}

export function clampCenter(p: Point, b: WorldBounds): Point {
  return {
    x: Math.min(b.maxX, Math.max(b.minX, p.x)),
    y: Math.min(b.maxY, Math.max(b.minY, p.y)),
  };
}

// ------------------------------------------------------------------ teclado

const KEY_DIRECTIONS: Record<string, Direction> = {
  ArrowUp: 'NE',
  KeyW: 'NE',
  ArrowRight: 'SE',
  KeyD: 'SE',
  ArrowDown: 'SW',
  KeyS: 'SW',
  ArrowLeft: 'NW',
  KeyA: 'NW',
};

/** Pela tecla física (`code`), então WASD funciona em qualquer layout. */
export function keyDirection(code: string): Direction | null {
  return KEY_DIRECTIONS[code] ?? null;
}

const STEP: Record<Direction, TilePos> = {
  NE: { x: 0, y: -1 },
  SE: { x: 1, y: 0 },
  SW: { x: 0, y: 1 },
  NW: { x: -1, y: 0 },
};

export function neighborTile(t: TilePos, d: Direction): TilePos {
  return { x: t.x + STEP[d].x, y: t.y + STEP[d].y };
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

interface ElementLike {
  tagName?: string;
  isContentEditable?: boolean;
}

/**
 * O motor anda com o teclado quando o foco está na página (body) ou dentro do
 * próprio jogo. Campos de texto e atalhos com Ctrl não são interceptados. Num
 * botão ou link do HUD, só WASD: quem acabou de clicar nele continua andando, e
 * as setas ficam com ele (trocar de aba, por exemplo).
 */
export function shouldHandleKey(e: KeyLike, parent: { contains(node: never): boolean }): boolean {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.defaultPrevented) return false;
  if (!keyDirection(e.code)) return false;
  const t = e.target as ElementLike | null;
  if (!t || typeof t !== 'object') return true;
  if (t.isContentEditable) return false;
  const tag = (t.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
  if (tag === 'BODY' || tag === 'HTML' || tag === '') return true;
  if (parent.contains(t as never)) return true;
  return (tag === 'BUTTON' || tag === 'A') && !e.code.startsWith('Arrow');
}

/**
 * Clique no mapa: tira o foco do que está fora do jogo (campo, aba, botão). O
 * Phaser cancela o `mousedown`, então o navegador não faz isso sozinho.
 */
export function releaseFocus(
  doc: { activeElement: object | null; body: unknown },
  parent: { contains(node: never): boolean },
): void {
  const focused = doc.activeElement as { blur?: () => void } | null;
  if (!focused || focused === doc.body || parent.contains(focused as never)) return;
  focused.blur?.();
}

/** Tecla segurada: o mesmo destino não é pedido de novo antes de `windowMs`. */
export class RepeatGate {
  private last = '';
  private at = -Infinity;

  constructor(private readonly windowMs = 400) {}

  allow(key: string, now: number): boolean {
    if (key === this.last && now - this.at < this.windowMs) return false;
    this.last = key;
    this.at = now;
    return true;
  }
}

// ------------------------------------------------------------------ oclusão

export interface BodyRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const SAMPLE_STEP = 3;

/**
 * Fração (0–1) do corpo do avatar, com os pés em `feet`, coberta por pixels
 * opacos do recorte em (`sx`, `sy`). Amostra uma grade de 3 px.
 */
export function occlusionCoverage(
  p: Pixels,
  sx: number,
  sy: number,
  feet: Point,
  body: BodyRect,
): number {
  let total = 0;
  let covered = 0;
  for (let y = feet.y + body.top; y < feet.y + body.bottom; y += SAMPLE_STEP) {
    for (let x = feet.x + body.left; x < feet.x + body.right; x += SAMPLE_STEP) {
      total++;
      const lx = Math.floor(x - sx);
      const ly = Math.floor(y - sy);
      if (lx < 0 || ly < 0 || lx >= p.width || ly >= p.height) continue;
      if (p.data[(ly * p.width + lx) * 4 + 3]! >= 128) covered++;
    }
  }
  return total === 0 ? 0 : covered / total;
}
