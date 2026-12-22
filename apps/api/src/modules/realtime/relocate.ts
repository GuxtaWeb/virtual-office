import {
  MS_PER_TILE,
  buildWalkGrid,
  currentTile,
  directionBetween,
  findNearestTile,
  findPath,
  idleMove,
  isWalkable,
  moveDurationMs,
  sampleMove,
  type MoveState,
  type OfficeMapData,
  type TilePos,
  type WalkGrid,
} from '@vo/shared';

/**
 * O movimento de alguém depois que o mapa mudou: o mesmo (o próprio objeto), se o que falta do
 * caminho ainda serve; senão, cortado no último tile bom antes do bloqueio. Quem está em cima do
 * bloqueio vai para o tile livre mais perto. O que já ficou para trás não conta.
 */
export function moveAfterMapChange(map: OfficeMapData, move: MoveState, now: number): MoveState {
  const grid = buildWalkGrid(map);
  const nodes = [move.from, ...move.path];
  /** Último nó por onde o avatar passou; parado, o tile onde está. */
  const reached =
    now - move.startedAt >= moveDurationMs(move)
      ? move.path.length
      : Math.max(0, Math.floor((now - move.startedAt) / MS_PER_TILE));

  const ahead = nodes.findIndex((tile, i) => i > reached && !isWalkable(grid, tile));
  const arrived = reached === move.path.length;
  if (ahead === -1 && (!arrived || isWalkable(grid, nodes[reached]!))) return move;

  if (ahead > reached + 1) {
    const direction = directionBetween(nodes[ahead - 2]!, nodes[ahead - 1]!);
    return { ...move, path: move.path.slice(0, ahead - 1), direction };
  }
  const { direction } = sampleMove(move, now);
  const tile = isWalkable(grid, nodes[reached]!)
    ? nodes[reached]!
    : nearestFreeTile(map, grid, currentTile(move, now));
  return idleMove(tile, now, direction);
}

/**
 * O tile livre ao lado de `from` (que está bloqueado): de preferência um de onde se chega ao
 * `spawn`, para ninguém ficar preso numa sala que a parede nova fechou. Ilhado, o `spawn`.
 */
function nearestFreeTile(map: OfficeMapData, grid: WalkGrid, from: TilePos): TilePos {
  const free = (tile: TilePos) => isWalkable(grid, tile);
  const leadsOut = (tile: TilePos) => free(tile) && findPath(grid, tile, map.spawn) !== null;
  const beside = (tile: TilePos) => Math.abs(tile.x - from.x) + Math.abs(tile.y - from.y) === 1;
  return (
    findNearestTile(grid, from, leadsOut, beside) ?? findNearestTile(grid, from, free) ?? map.spawn
  );
}
