import type { TilePos } from './iso.js';

/** Grade de caminhabilidade. `walkable[y * width + x]` = 1 se dá para pisar. */
export interface WalkGrid {
  width: number;
  height: number;
  walkable: Uint8Array;
}

export interface FindPathOptions {
  /** Máximo de nós expandidos antes de desistir. Padrão: width × height. */
  maxExpanded?: number;
}

function inBounds(g: WalkGrid, p: TilePos): boolean {
  return (
    Number.isInteger(p.x) &&
    Number.isInteger(p.y) &&
    p.x >= 0 &&
    p.y >= 0 &&
    p.x < g.width &&
    p.y < g.height
  );
}

export function isWalkable(g: WalkGrid, p: TilePos): boolean {
  return inBounds(g, p) && g.walkable[p.y * g.width + p.x] === 1;
}

/** Ordem fixa de vizinhos: +x, +y, −x, −y. Faz parte do contrato de determinismo. */
const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Heap binário mínimo por (f, h, seq). O desempate por `seq` torna a busca determinística. */
class OpenHeap {
  private nodes: number[] = [];
  private f: number[] = [];
  private h: number[] = [];
  private seq: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: number, f: number, h: number, seq: number): void {
    this.nodes.push(node);
    this.f.push(f);
    this.h.push(h);
    this.seq.push(seq);
    this.up(this.nodes.length - 1);
  }

  pop(): number {
    const top = this.nodes[0]!;
    const last = this.nodes.length - 1;
    this.swap(0, last);
    this.nodes.pop();
    this.f.pop();
    this.h.pop();
    this.seq.pop();
    if (this.nodes.length > 0) this.down(0);
    return top;
  }

  private less(a: number, b: number): boolean {
    if (this.f[a] !== this.f[b]) return this.f[a]! < this.f[b]!;
    if (this.h[a] !== this.h[b]) return this.h[a]! < this.h[b]!;
    return this.seq[a]! < this.seq[b]!;
  }

  private swap(a: number, b: number): void {
    for (const arr of [this.nodes, this.f, this.h, this.seq]) {
      const t = arr[a]!;
      arr[a] = arr[b]!;
      arr[b] = t;
    }
  }

  private up(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  private down(i: number): void {
    const n = this.nodes.length;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let best = i;
      if (l < n && this.less(l, best)) best = l;
      if (r < n && this.less(r, best)) best = r;
      if (best === i) return;
      this.swap(i, best);
      i = best;
    }
  }
}

/**
 * A* em 4 direções, custo uniforme, heurística Manhattan. Determinístico: as
 * mesmas entradas geram a mesma rota no cliente e no servidor.
 *
 * Devolve a rota sem `from` e com `to`; `[]` se `from == to`; `null` se `to`
 * estiver fora do mapa, bloqueado ou inalcançável, ou se passar de `maxExpanded`.
 * `from` pode estar bloqueado (o jogador pode estar num tile que acabou de fechar).
 */
export function findPath(
  g: WalkGrid,
  from: TilePos,
  to: TilePos,
  opts: FindPathOptions = {},
): TilePos[] | null {
  if (!inBounds(g, from) || !isWalkable(g, to)) return null;
  if (from.x === to.x && from.y === to.y) return [];

  const { width } = g;
  const total = g.width * g.height;
  const maxExpanded = opts.maxExpanded ?? total;
  const start = from.y * width + from.x;
  const goal = to.y * width + to.x;
  const heuristic = (node: number) =>
    Math.abs((node % width) - to.x) + Math.abs(Math.floor(node / width) - to.y);

  const gScore = new Int32Array(total).fill(-1);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  const open = new OpenHeap();
  let seq = 0;
  let expanded = 0;

  gScore[start] = 0;
  const h0 = heuristic(start);
  open.push(start, h0, h0, seq++);

  while (open.size > 0) {
    const current = open.pop();
    if (closed[current]) continue;
    if (current === goal) return reconstruct(cameFrom, start, goal, width);
    closed[current] = 1;
    if (++expanded > maxExpanded) return null;

    const cx = current % width;
    const cy = Math.floor(current / width);
    const nextG = gScore[current]! + 1;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= g.width || ny >= g.height) continue;
      const neighbor = ny * width + nx;
      if (closed[neighbor] || g.walkable[neighbor] !== 1) continue;
      const known = gScore[neighbor]!;
      if (known !== -1 && known <= nextG) continue;
      gScore[neighbor] = nextG;
      cameFrom[neighbor] = current;
      const h = heuristic(neighbor);
      open.push(neighbor, nextG + h, h, seq++);
    }
  }
  return null;
}

function reconstruct(cameFrom: Int32Array, start: number, goal: number, width: number): TilePos[] {
  const path: TilePos[] = [];
  for (let node = goal; node !== start; node = cameFrom[node]!) {
    path.push({ x: node % width, y: Math.floor(node / width) });
  }
  return path.reverse();
}

/**
 * O tile mais perto de `from`, em passos, que passa em `accept`, ou `null`. A busca só anda por
 * tiles caminháveis que passam em `within`; empates seguem a ordem fixa de vizinhos.
 */
export function findNearestTile(
  g: WalkGrid,
  from: TilePos,
  accept: (tile: TilePos) => boolean,
  within: (tile: TilePos) => boolean = () => true,
): TilePos | null {
  const seen = new Set([from.y * g.width + from.x]);
  const queue: TilePos[] = [from];
  for (const tile of queue) {
    if (accept(tile)) return tile;
    for (const [dx, dy] of NEIGHBORS) {
      const next = { x: tile.x + dx, y: tile.y + dy };
      const index = next.y * g.width + next.x;
      if (!isWalkable(g, next) || seen.has(index) || !within(next)) continue;
      seen.add(index);
      queue.push(next);
    }
  }
  return null;
}
