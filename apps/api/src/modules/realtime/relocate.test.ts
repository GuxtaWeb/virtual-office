import {
  MS_PER_TILE,
  buildWalkGrid,
  finalTile,
  idleMove,
  isWalkable,
  sampleMove,
  type FloorKind,
  type MoveState,
  type OfficeMapData,
  type TilePos,
  type WallKind,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { moveAfterMapChange } from './relocate.js';

const T0 = 1_000_000;

/** `#` é parede, espaço é vazio (sem piso), `T` é uma mesa de um tile, `S` é o spawn e `.` é piso. */
function drawMap(rows: string[]): OfficeMapData {
  const width = rows[0]!.length;
  const chars = rows.flatMap((row) => [...row]);
  const at = (index: number): TilePos => ({ x: index % width, y: Math.floor(index / width) });
  return {
    schemaVersion: 1,
    width,
    height: rows.length,
    floor: chars.map((c): FloorKind | null => (c === ' ' ? null : 'concrete')),
    walls: chars.map((c): WallKind | null => (c === '#' ? 'plaster' : null)),
    furniture: chars.flatMap((c, i) =>
      c === 'T' ? [{ id: `t${i}`, kind: 'plant' as const, ...at(i), rotation: 0 as const }] : [],
    ),
    zones: [],
    spawn: at(chars.indexOf('S')),
  };
}

/** De (0,1) a (4,1), saindo em T0. */
const walking: MoveState = {
  from: { x: 0, y: 1 },
  path: [1, 2, 3, 4].map((x) => ({ x, y: 1 })),
  startedAt: T0,
  direction: 'SE',
};

describe('moveAfterMapChange: caminho', () => {
  it('caminho ainda livre: o mesmo movimento', () => {
    const map = drawMap(['######', '.....S', '######']);
    expect(moveAfterMapChange(map, walking, T0 + 300)).toBe(walking);
  });

  it('bloqueio só no que já ficou para trás não muda nada', () => {
    const map = drawMap(['......', '##...S', '......']);
    expect(moveAfterMapChange(map, walking, T0 + 2.4 * MS_PER_TILE)).toBe(walking);
  });

  it('quem está saindo do tile que fechou continua, porque o caminho à frente é bom', () => {
    const map = drawMap(['......', '..#..S', '......']);
    expect(moveAfterMapChange(map, walking, T0 + 2.2 * MS_PER_TILE)).toBe(walking);
  });

  it('bloqueado no meio: anda até o último tile bom, sem salto agora', () => {
    const map = drawMap(['......', '...#.S', '......']);
    const now = T0 + 0.5 * MS_PER_TILE;
    const move = moveAfterMapChange(map, walking, now);
    expect(move).toEqual({ ...walking, path: walking.path.slice(0, 2) });
    expect(sampleMove(move, now)).toEqual(sampleMove(walking, now));
  });

  it('depois de cortado, olha para onde ia no último passo que sobrou', () => {
    const turning: MoveState = {
      from: { x: 0, y: 0 },
      path: [
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      startedAt: T0,
      direction: 'NW',
    };
    const map = drawMap(['..S', '#..', '...']);
    expect(moveAfterMapChange(map, turning, T0)).toMatchObject({
      path: turning.path.slice(0, 2),
      direction: 'SW',
    });
  });

  it('a caminho de um tile que fechou: para no tile de onde saiu, olhando para o bloqueio', () => {
    const map = drawMap(['......', '..#..S', '......']);
    const now = T0 + 1.7 * MS_PER_TILE;
    expect(moveAfterMapChange(map, walking, now)).toEqual(idleMove({ x: 1, y: 1 }, now, 'SE'));
  });

  it('o tile de onde saiu e o próximo fecharam: vai para o livre ao lado de onde está', () => {
    const map = drawMap(['......', '.##..S', '......']);
    const now = T0 + 1.2 * MS_PER_TILE;
    expect(moveAfterMapChange(map, walking, now)).toEqual(idleMove({ x: 1, y: 2 }, now, 'SE'));
  });
});

describe('moveAfterMapChange: parado', () => {
  const at = (x: number, y: number) => idleMove({ x, y }, T0, 'NE');
  const now = T0 + 5_000;

  it('num tile que continua livre, não se mexe', () => {
    const idle = at(1, 1);
    expect(moveAfterMapChange(drawMap(['...', '..S', '...']), idle, now)).toBe(idle);
  });

  it.each([
    ['parede', '.#S'],
    ['móvel', '.TS'],
    ['piso vazio', '. S'],
  ])('em cima do bloqueio (%s): o tile livre mais perto', (_, middle) => {
    const map = drawMap(['...', middle, '...']);
    expect(moveAfterMapChange(map, at(1, 1), now)).toEqual(idleMove({ x: 2, y: 1 }, now, 'NE'));
  });

  it('quem já chegou ao fim de uma rota também conta como parado', () => {
    const map = drawMap(['......', '....#S', '......']);
    const later = T0 + 60_000;
    expect(moveAfterMapChange(map, walking, later)).toEqual(idleMove({ x: 5, y: 1 }, later, 'SE'));
  });

  it('entre dois vizinhos, prefere o que tem saída, e não uma sala que a parede fechou', () => {
    // A porta (2,1) virou parede: à direita sobrou uma sala sem saída.
    const map = drawMap(['S.###', '..#.#', '..###']);
    expect(finalTile(moveAfterMapChange(map, at(2, 1), now))).toEqual({ x: 1, y: 1 });
  });

  it('com todos os vizinhos sem saída, fica no mais perto mesmo assim', () => {
    const map = drawMap(['S.####', '..##.#', '..####']);
    expect(finalTile(moveAfterMapChange(map, at(3, 1), now))).toEqual({ x: 4, y: 1 });
  });

  it('ilhado: volta para o spawn', () => {
    const map = drawMap(['####S', '####.', '####.', '####.']);
    expect(finalTile(moveAfterMapChange(map, at(1, 1), now))).toEqual(map.spawn);
  });

  it('fora de um mapa que encolheu: o tile da borda ao lado, ou o spawn', () => {
    const map = drawMap(['S..', '...', '...']);
    expect(finalTile(moveAfterMapChange(map, at(3, 1), now))).toEqual({ x: 2, y: 1 });
    expect(finalTile(moveAfterMapChange(map, at(9, 9), now))).toEqual(map.spawn);
  });
});

it('para qualquer mapa e instante, o que resta do caminho é todo caminhável', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  for (let round = 0; round < 2_000; round++) {
    const cells = Array.from({ length: 36 }, (): string => (random() < 0.35 ? '#' : '.'));
    cells[Math.floor(random() * 36)] = 'S';
    const map = drawMap([0, 6, 12, 18, 24, 30].map((i) => cells.slice(i, i + 6).join('')));
    const now = T0 + Math.floor(random() * 6 * MS_PER_TILE);
    const move = moveAfterMapChange(map, walking, now);
    const grid = buildWalkGrid(map);
    for (let t = now; t <= now + 6 * MS_PER_TILE; t += MS_PER_TILE) {
      const done = Math.max(0, Math.floor((t - move.startedAt) / MS_PER_TILE));
      for (const tile of move.path.slice(done)) expect(isWalkable(grid, tile)).toBe(true);
    }
    expect(isWalkable(grid, finalTile(move))).toBe(true);
  }
});
