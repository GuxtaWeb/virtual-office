import {
  MAX_PATH_TILES,
  MS_PER_TILE,
  createDefaultOfficeMap,
  createZoneLookup,
  finalTile,
  idleMove,
  sampleMove,
  type FloorKind,
  type MoveState,
  type OfficeMapData,
  type OfficeRole,
  type TilePos,
  type WallKind,
  type ZoneKind,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { canBypassLocks, occupiedZoneIds, planMove, type MovePlanInput } from './movement-rules.js';

const T0 = 1_000_000;
const office = createDefaultOfficeMap();
const spawn = office.spawn;

/**
 * Mapa a partir de um desenho: `#` é parede, `.` é piso e uma letra minúscula é piso da zona com
 * esse id. Serve para montar rotas que a planta padrão não tem (atalho por uma sala, área isolada).
 */
function drawMap(rows: string[], zones: Record<string, ZoneKind> = {}): OfficeMapData {
  const height = rows.length;
  const width = rows[0]!.length;
  const floor: (FloorKind | null)[] = [];
  const walls: (WallKind | null)[] = [];
  const tiles: Record<string, number[]> = {};
  rows.forEach((row, y) => {
    [...row].forEach((char, x) => {
      floor.push('concrete');
      walls.push(char === '#' ? 'plaster' : null);
      if (char !== '#' && char !== '.') (tiles[char] ??= []).push(y * width + x);
    });
  });
  return {
    schemaVersion: 1,
    width,
    height,
    floor,
    walls,
    furniture: [],
    zones: Object.entries(zones).map(([id, kind]) => ({
      id,
      name: id,
      kind,
      tiles: tiles[id] ?? [],
    })),
    spawn: { x: 0, y: 0 },
  };
}

/** Serpentina de 64 × 9: as linhas pares são corredores e as ímpares, paredes com uma passagem. */
function serpentine(): OfficeMapData {
  const rows: string[] = [];
  for (let y = 0; y < 9; y++) {
    if (y % 2 === 0) rows.push('.'.repeat(64));
    else if (y % 4 === 1) rows.push('#'.repeat(63) + '.');
    else rows.push('.' + '#'.repeat(63));
  }
  return drawMap(rows);
}

function input(overrides: Partial<MovePlanInput> & Pick<MovePlanInput, 'to'>): MovePlanInput {
  return {
    map: office,
    move: idleMove(spawn, T0),
    role: 'MEMBER',
    lockedZoneIds: [],
    now: T0,
    ...overrides,
  };
}

function planOk(overrides: Partial<MovePlanInput> & Pick<MovePlanInput, 'to'>): MoveState {
  const plan = planMove(input(overrides));
  if (!plan.ok) throw new Error(`rota recusada: ${plan.code}`);
  return plan.move;
}

/** Nó `i` da sequência [from, ...path]. */
const node = (m: MoveState, i: number): TilePos => (i === 0 ? m.from : m.path[i - 1]!);
const zoneOf = (map: OfficeMapData, p: TilePos) => createZoneLookup(map)(p)?.id ?? null;

describe('planMove: rota a partir do próximo tile', () => {
  it('parado: a rota sai do tile atual agora e termina no destino', () => {
    const move = planOk({ to: { x: 13, y: 20 } });
    expect(move.from).toEqual(spawn);
    expect(move.startedAt).toBe(T0);
    // De (27,20) a (13,20) o único caminho mínimo é a linha reta.
    expect(move.path).toHaveLength(14);
    expect(move.path[0]).toEqual({ x: 26, y: 20 });
    expect(finalTile(move)).toEqual({ x: 13, y: 20 });
    expect(move.direction).toBe('NW');
  });

  it('destino igual ao tile atual é válido: o avatar fica onde está', () => {
    expect(planOk({ to: spawn })).toEqual({
      from: spawn,
      path: [],
      startedAt: T0,
      direction: 'SE',
    });
  });

  it('mudar de rota no meio do passo mantém a posição: sem voltar nem teleportar', () => {
    const first = planOk({ to: { x: 13, y: 20 } });
    const now = T0 + MS_PER_TILE * 1.5; // no meio do 2º passo, de (26,20) para (25,20)
    const second = planOk({ move: first, to: { x: 27, y: 23 }, now });

    expect(sampleMove(second, now)).toEqual(sampleMove(first, now));
    expect(second.from).toEqual({ x: 26, y: 20 });
    expect(second.path[0]).toEqual({ x: 25, y: 20 });
    expect(second.startedAt).toBe(T0 + MS_PER_TILE);
    expect(finalTile(second)).toEqual({ x: 27, y: 23 });
    // Daí em diante a rota nova segue passo a passo (vizinhos de 4 direções).
    for (let i = 1; i <= second.path.length; i++) {
      const a = node(second, i - 1);
      const b = node(second, i);
      expect(Math.abs(a.x - b.x) + Math.abs(a.y - b.y)).toBe(1);
    }
  });

  it('destino igual ao próximo tile: só termina o passo em andamento', () => {
    const first = planOk({ to: { x: 13, y: 20 } });
    const now = T0 + MS_PER_TILE * 1.5;
    const second = planOk({ move: first, to: { x: 25, y: 20 }, now });
    expect(second).toMatchObject({
      from: { x: 26, y: 20 },
      path: [{ x: 25, y: 20 }],
      startedAt: T0 + MS_PER_TILE,
    });
  });
});

describe('planMove: PATH_NOT_FOUND', () => {
  it('parede, móvel que bloqueia e tile fora do mapa', () => {
    expect(planMove(input({ to: { x: 23, y: 1 } }))).toEqual({ ok: false, code: 'PATH_NOT_FOUND' });
    expect(planMove(input({ to: { x: 25, y: 17 } }))).toEqual({
      ok: false,
      code: 'PATH_NOT_FOUND',
    });
    expect(planMove(input({ to: { x: 40, y: 40 } }))).toEqual({
      ok: false,
      code: 'PATH_NOT_FOUND',
    });
  });

  it('área isolada', () => {
    const map = drawMap(['.....#...', '.....#...', '.....#...', '.....#...']);
    const plan = planMove(input({ map, move: idleMove({ x: 0, y: 0 }, T0), to: { x: 8, y: 0 } }));
    expect(plan).toEqual({ ok: false, code: 'PATH_NOT_FOUND' });
  });

  it(`rota com mais de ${MAX_PATH_TILES} passos é recusada, nunca cortada`, () => {
    const map = serpentine();
    const move = idleMove({ x: 0, y: 0 }, T0);
    // (2,6) fica a exatamente 256 passos; (1,6), a 257.
    const longest = planOk({ map, move, to: { x: 2, y: 6 } });
    expect(longest.path).toHaveLength(MAX_PATH_TILES);
    expect(planMove(input({ map, move, to: { x: 1, y: 6 } }))).toEqual({
      ok: false,
      code: 'PATH_NOT_FOUND',
    });
  });
});

describe('planMove: salas trancadas', () => {
  const insideAurora: TilePos = { x: 25, y: 2 };

  it('MEMBER de fora não entra: destino dentro da sala trancada → ZONE_LOCKED', () => {
    expect(planMove(input({ to: insideAurora, lockedZoneIds: ['meeting-a'] }))).toEqual({
      ok: false,
      code: 'ZONE_LOCKED',
    });
    // A outra sala continua aberta.
    expect(planMove(input({ to: { x: 25, y: 9 }, lockedZoneIds: ['meeting-a'] })).ok).toBe(true);
  });

  it.each<OfficeRole>(['OWNER', 'ADMIN'])('%s entra na sala trancada', (role) => {
    const move = planOk({ role, to: insideAurora, lockedZoneIds: ['meeting-a'] });
    expect(finalTile(move)).toEqual(insideAurora);
    expect(move.path).toContainEqual({ x: 23, y: 4 }); // pela porta
  });

  it('quem já está dentro anda pela sala e sai', () => {
    const inside = idleMove({ x: 24, y: 4 }, T0);
    const locked = ['meeting-a'];
    expect(finalTile(planOk({ move: inside, to: insideAurora, lockedZoneIds: locked }))).toEqual(
      insideAurora,
    );
    expect(finalTile(planOk({ move: inside, to: { x: 22, y: 4 }, lockedZoneIds: locked }))).toEqual(
      { x: 22, y: 4 },
    );
    // Mas não entra em outra sala trancada.
    expect(
      planMove(
        input({ move: inside, to: { x: 25, y: 9 }, lockedZoneIds: ['meeting-a', 'meeting-b'] }),
      ),
    ).toEqual({ ok: false, code: 'ZONE_LOCKED' });
  });

  it('destino fora da sala trancada: a rota contorna a sala', () => {
    const map = drawMap(['.........', '...aaa...', '...aaa...', '...aaa...', '.........'], {
      a: 'PRIVATE',
    });
    const from = idleMove({ x: 0, y: 2 }, T0);
    const to = { x: 8, y: 2 };

    const open = planOk({ map, move: from, to });
    expect(open.path).toHaveLength(8);
    expect(open.path.some((tile) => zoneOf(map, tile) === 'a')).toBe(true);

    const around = planOk({ map, move: from, to, lockedZoneIds: ['a'] });
    expect(finalTile(around)).toEqual(to);
    expect(around.path).toHaveLength(12);
    expect(around.path.some((tile) => zoneOf(map, tile) === 'a')).toBe(false);
  });

  it('sem caminho em volta da sala trancada → PATH_NOT_FOUND', () => {
    const map = drawMap(['#########', '...aaa...', '...aaa...', '...aaa...', '#########'], {
      a: 'PRIVATE',
    });
    const plan = planMove(
      input({ map, move: idleMove({ x: 0, y: 2 }, T0), to: { x: 8, y: 2 }, lockedZoneIds: ['a'] }),
    );
    expect(plan).toEqual({ ok: false, code: 'PATH_NOT_FOUND' });
  });
});

describe('occupiedZoneIds e canBypassLocks', () => {
  it('zonas com alguém dentro agora, pelo tile atual de cada um', () => {
    const walking = planOk({ to: { x: 13, y: 20 } });
    const players = [
      { move: idleMove({ x: 25, y: 2 }, T0) }, // Sala Aurora
      { move: walking }, // recepção, andando
      { move: idleMove({ x: 23, y: 4 }, T0) }, // porta: fora de qualquer zona
    ];
    expect(occupiedZoneIds(office, players, T0)).toEqual(new Set(['meeting-a', 'reception']));
    // Ao chegar a (13,20) o jogador que andava continua na recepção.
    expect(occupiedZoneIds(office, players, T0 + 60_000)).toEqual(
      new Set(['meeting-a', 'reception']),
    );
    expect(occupiedZoneIds(office, [], T0)).toEqual(new Set());
  });

  it('só OWNER e ADMIN passam pela tranca', () => {
    expect(canBypassLocks('OWNER')).toBe(true);
    expect(canBypassLocks('ADMIN')).toBe(true);
    expect(canBypassLocks('MEMBER')).toBe(false);
  });
});
