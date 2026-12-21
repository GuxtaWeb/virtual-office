import { MS_PER_TILE } from './constants.js';
import { directionBetween, type Direction, type Point, type TilePos } from './iso.js';

/**
 * Estado de movimento de um avatar. É autossuficiente: qualquer cliente calcula
 * a posição em qualquer instante só com ele e o relógio do servidor.
 */
export interface MoveState {
  /** Tile de partida. */
  from: TilePos;
  /** Tiles a percorrer, sem `from`. Vazio = parado em `from`. */
  path: TilePos[];
  /** Instante (ms epoch do servidor) em que o avatar sai de `from`. */
  startedAt: number;
  /** Para onde o avatar olha ao terminar o caminho (ou parado). */
  direction: Direction;
}

export interface MoveSample {
  position: Point;
  direction: Direction;
  moving: boolean;
}

const copy = (p: TilePos): TilePos => ({ x: p.x, y: p.y });

/** Nó `i` da sequência [from, ...path]. */
function nodeAt(m: MoveState, i: number): TilePos {
  return i === 0 ? m.from : m.path[i - 1]!;
}

export function finalTile(m: MoveState): TilePos {
  return m.path.length > 0 ? m.path[m.path.length - 1]! : m.from;
}

export function idleMove(at: TilePos, now: number, direction: Direction = 'SE'): MoveState {
  return { from: copy(at), path: [], startedAt: now, direction };
}

export function moveDurationMs(m: MoveState): number {
  return m.path.length * MS_PER_TILE;
}

/** Posição contínua, direção e se está andando no instante `now`. */
export function sampleMove(m: MoveState, now: number): MoveSample {
  const elapsed = now - m.startedAt;
  if (m.path.length === 0 || elapsed >= moveDurationMs(m)) {
    const end = finalTile(m);
    return { position: { x: end.x, y: end.y }, direction: m.direction, moving: false };
  }
  if (elapsed <= 0) {
    return {
      position: { x: m.from.x, y: m.from.y },
      direction: directionBetween(m.from, m.path[0]!),
      moving: false,
    };
  }
  const segment = Math.floor(elapsed / MS_PER_TILE);
  const t = (elapsed - segment * MS_PER_TILE) / MS_PER_TILE;
  const a = nodeAt(m, segment);
  const b = nodeAt(m, segment + 1);
  return {
    position: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
    direction: directionBetween(a, b),
    moving: true,
  };
}

/** Tile mais próximo da posição atual (para zona, voz e chat de sala). */
export function currentTile(m: MoveState, now: number): TilePos {
  const { position } = sampleMove(m, now);
  return { x: Math.round(position.x) + 0, y: Math.round(position.y) + 0 };
}

/**
 * O próximo tile que o avatar alcança e quando. Parado, ou exatamente sobre um
 * tile, devolve esse tile e `now`. Toda rota nova parte daqui.
 */
export function nextAnchor(m: MoveState, now: number): { tile: TilePos; at: number } {
  const elapsed = now - m.startedAt;
  if (m.path.length === 0 || elapsed >= moveDurationMs(m))
    return { tile: copy(finalTile(m)), at: now };
  if (elapsed <= 0) return { tile: copy(m.from), at: now };
  const segment = Math.floor(elapsed / MS_PER_TILE);
  if (elapsed === segment * MS_PER_TILE) return { tile: copy(nodeAt(m, segment)), at: now };
  return { tile: copy(nodeAt(m, segment + 1)), at: m.startedAt + (segment + 1) * MS_PER_TILE };
}

/**
 * Monta o novo `MoveState` ao mudar de rota em `now`. `pathFromAnchor` é a rota
 * calculada a partir de `nextAnchor(m, now).tile`. O trecho que o avatar está
 * percorrendo é mantido, então a posição em `now` não muda (sem voltar nem
 * teleportar).
 */
export function composeMove(
  m: MoveState,
  now: number,
  pathFromAnchor: readonly TilePos[],
): MoveState {
  const elapsed = now - m.startedAt;
  let from: TilePos;
  let prefix: TilePos[] = [];
  let startedAt = now;

  if (m.path.length === 0 || elapsed >= moveDurationMs(m)) {
    from = finalTile(m);
  } else if (elapsed <= 0) {
    from = m.from;
  } else {
    const segment = Math.floor(elapsed / MS_PER_TILE);
    from = nodeAt(m, segment);
    if (elapsed !== segment * MS_PER_TILE) {
      prefix = [nodeAt(m, segment + 1)];
      startedAt = m.startedAt + segment * MS_PER_TILE;
    }
  }

  const path = [...prefix, ...pathFromAnchor].map(copy);
  const direction =
    path.length > 0
      ? directionBetween(path.length > 1 ? path[path.length - 2]! : from, path[path.length - 1]!)
      : m.direction;
  return { from: copy(from), path, startedAt, direction };
}
