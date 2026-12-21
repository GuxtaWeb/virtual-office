import {
  composeMove,
  findPath,
  isWalkable,
  moveDurationMs,
  nextAnchor,
  sampleMove,
  type MoveState,
  type TilePos,
  type WalkGrid,
} from '@vo/shared';

/**
 * Movimento local (sem servidor) da demonstração da Fase 1. Usa as mesmas
 * regras que o servidor vai usar: rota a partir de `nextAnchor` e `composeMove`,
 * então mudar de rota no meio do caminho não teleporta o avatar.
 */

/** Nova rota até `target`, ou `null` se não houver caminho (ou se já estiver parado lá). */
export function planMoveTo(
  grid: WalkGrid,
  move: MoveState,
  target: TilePos,
  now: number,
): MoveState | null {
  const anchor = nextAnchor(move, now);
  const path = findPath(grid, anchor.tile, target);
  if (!path) return null;
  if (path.length === 0 && !sampleMove(move, now).moving) return null;
  return composeMove(move, now, path);
}

/** Instante em que o avatar chega ao fim da rota. */
export function moveEndsAt(move: MoveState): number {
  return move.startedAt + moveDurationMs(move);
}

/** Tile caminhável mais próximo de `p` (busca em largura), ou `null` se não houver nenhum. */
export function nearestWalkable(grid: WalkGrid, p: TilePos): TilePos | null {
  const start = {
    x: Math.min(grid.width - 1, Math.max(0, Math.round(p.x))),
    y: Math.min(grid.height - 1, Math.max(0, Math.round(p.y))),
  };
  const seen = new Uint8Array(grid.width * grid.height);
  const queue: TilePos[] = [start];
  seen[start.y * grid.width + start.x] = 1;
  for (let i = 0; i < queue.length; i++) {
    const t = queue[i]!;
    if (isWalkable(grid, t)) return t;
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ] as const) {
      const n = { x: t.x + dx, y: t.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= grid.width || n.y >= grid.height) continue;
      const k = n.y * grid.width + n.x;
      if (seen[k]) continue;
      seen[k] = 1;
      queue.push(n);
    }
  }
  return null;
}

export interface PatrolStep {
  move: MoveState;
  /** Índice do ponto da ronda para onde o avatar está indo. */
  index: number;
  arrivesAt: number;
}

/** Próximo trecho de uma ronda circular, pulando pontos inalcançáveis. */
export function patrolStep(
  grid: WalkGrid,
  move: MoveState,
  waypoints: readonly TilePos[],
  index: number,
  now: number,
): PatrolStep | null {
  for (let k = 1; k <= waypoints.length; k++) {
    const next = (index + k) % waypoints.length;
    const planned = planMoveTo(grid, move, waypoints[next]!, now);
    if (planned) return { move: planned, index: next, arrivesAt: moveEndsAt(planned) };
  }
  return null;
}
