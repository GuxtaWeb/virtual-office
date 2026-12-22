import {
  createDefaultOfficeMap,
  FLOOR_KINDS,
  FURNITURE_CATALOG,
  FURNITURE_KINDS,
  furnitureFootprint,
  officeMapSchema,
  tileIndex,
  WALL_KINDS,
  ZONE_KINDS,
  type FurnitureInstance,
  type OfficeMapData,
  type TilePos,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { applyEdit, type MapEdit } from './edits';

/** Sala vazia de 10 × 8, toda com piso, com a entrada no canto (9, 7). */
function emptyMap(patch: Partial<OfficeMapData> = {}): OfficeMapData {
  return {
    schemaVersion: 1,
    width: 10,
    height: 8,
    floor: new Array(80).fill('wood'),
    walls: new Array(80).fill(null),
    furniture: [],
    zones: [],
    spawn: { x: 9, y: 7 },
    ...patch,
  };
}

const at = (x: number, y: number): TilePos => ({ x, y });
const index = (x: number, y: number) => y * 10 + x;

/** Aplica as edições em sequência; todas têm de ser aceitas, e nenhuma mexe no mapa de entrada. */
function apply(map: OfficeMapData, ...edits: MapEdit[]): OfficeMapData {
  return edits.reduce((current, edit) => {
    const before = structuredClone(current);
    const result = applyEdit(current, edit);
    expect(current).toEqual(before);
    if ('refused' in result) throw new Error(`recusada: ${result.refused}`);
    expect(officeMapSchema.safeParse(result.map).error?.issues ?? []).toEqual([]);
    return result.map;
  }, map);
}

function refusal(map: OfficeMapData, edit: MapEdit): string {
  const result = applyEdit(map, edit);
  if (!('refused' in result)) throw new Error('era para recusar');
  return result.refused;
}

const desk = (x: number, y: number, rotation: 0 | 1 = 0): MapEdit => ({
  type: 'place',
  kind: 'desk',
  x,
  y,
  rotation,
});
const room = (id: string, name = 'Sala'): MapEdit => ({
  type: 'zone',
  zone: { id, name, kind: 'PRIVATE' },
});

describe('piso', () => {
  it('pinta e apaga os tiles pedidos', () => {
    let map = apply(emptyMap(), { type: 'floor', tiles: [at(1, 1), at(2, 1)], kind: 'concrete' });
    expect(map.floor[index(1, 1)]).toBe('concrete');
    expect(map.floor[index(2, 1)]).toBe('concrete');
    expect(map.floor[index(3, 1)]).toBe('wood');
    map = apply(map, { type: 'floor', tiles: [at(1, 1)], kind: null });
    expect(map.floor[index(1, 1)]).toBeNull();
  });

  it('apagar tira o tile da sala a que pertencia', () => {
    const map = apply(
      emptyMap(),
      room('a'),
      { type: 'zone-tiles', zoneId: 'a', tiles: [at(1, 1), at(2, 1)], inside: true },
      { type: 'floor', tiles: [at(1, 1)], kind: null },
    );
    expect(map.zones[0]!.tiles).toEqual([index(2, 1)]);
  });

  it('não apaga embaixo de móvel nem no ponto de entrada; o resto do pedido vale', () => {
    const map = apply(emptyMap(), desk(1, 1));
    const erase = (...tiles: TilePos[]): MapEdit => ({ type: 'floor', tiles, kind: null });
    expect(refusal(map, erase(at(2, 1)))).toBe('Há um móvel aqui. Tire o móvel primeiro.');
    expect(refusal(map, erase(at(9, 7)))).toBe(
      'Este é o ponto de entrada. Mude a entrada de lugar primeiro.',
    );
    const next = apply(map, erase(at(1, 1), at(4, 4), at(9, 7)));
    expect(next.floor[index(1, 1)]).toBe('wood');
    expect(next.floor[index(4, 4)]).toBeNull();
  });

  it('o que não muda nada devolve o mesmo mapa', () => {
    const map = emptyMap();
    expect(applyEdit(map, { type: 'floor', tiles: [at(0, 0)], kind: 'wood' })).toEqual({ map });
    const result = applyEdit(map, { type: 'floor', tiles: [at(0, 0)], kind: 'wood' });
    expect('map' in result && result.map).toBe(map);
  });

  it('ignora tiles fora do mapa e recusa quando todos estão fora', () => {
    const map = apply(emptyMap(), {
      type: 'floor',
      tiles: [at(-1, 0), at(10, 0), at(0, 8), at(0, 0)],
      kind: 'concrete',
    });
    expect(map.floor.filter((kind) => kind === 'concrete')).toHaveLength(1);
    expect(refusal(map, { type: 'floor', tiles: [at(10, 0)], kind: 'concrete' })).toBe(
      'Fora do mapa.',
    );
  });
});

describe('paredes', () => {
  it('ergue, troca e derruba; erguer tira o tile da sala', () => {
    let map = apply(
      emptyMap(),
      room('a'),
      { type: 'zone-tiles', zoneId: 'a', tiles: [at(1, 1), at(2, 1)], inside: true },
      { type: 'wall', tiles: [at(1, 1)], kind: 'brick' },
    );
    expect(map.walls[index(1, 1)]).toBe('brick');
    expect(map.zones[0]!.tiles).toEqual([index(2, 1)]);
    map = apply(map, { type: 'wall', tiles: [at(1, 1)], kind: 'glass' });
    expect(map.walls[index(1, 1)]).toBe('glass');
    map = apply(map, { type: 'wall', tiles: [at(1, 1)], kind: null });
    expect(map.walls[index(1, 1)]).toBeNull();
  });

  it('não ergue sobre móvel, nem tapete, nem no ponto de entrada', () => {
    const map = apply(emptyMap(), { type: 'place', kind: 'rug', x: 1, y: 1, rotation: 0 });
    const wall = (tile: TilePos): MapEdit => ({ type: 'wall', tiles: [tile], kind: 'plaster' });
    expect(refusal(map, wall(at(3, 2)))).toContain('Há um móvel aqui');
    expect(refusal(map, wall(at(9, 7)))).toContain('ponto de entrada');
  });

  it('derrubar parede vale em qualquer lugar', () => {
    const map = emptyMap();
    expect(applyEdit(map, { type: 'wall', tiles: [at(9, 7)], kind: null })).toEqual({ map });
  });
});

describe('móveis', () => {
  it('põe com um id novo, sem repetir os que já existem', () => {
    const odd: FurnitureInstance[] = [
      { id: 'f7', kind: 'chair', x: 0, y: 0, rotation: 0 },
      { id: 'mesa-do-chefe', kind: 'chair', x: 1, y: 0, rotation: 0 },
      { id: `f${'9'.repeat(60)}`, kind: 'chair', x: 2, y: 0, rotation: 0 },
    ];
    const map = apply(emptyMap({ furniture: odd }), desk(1, 1), desk(1, 2));
    expect(map.furniture.slice(3)).toEqual([
      { id: 'f8', kind: 'desk', x: 1, y: 1, rotation: 0 },
      { id: 'f9', kind: 'desk', x: 1, y: 2, rotation: 0 },
    ]);
  });

  it('recusa fora do mapa, sem piso, em cima de parede e em cima de outro móvel', () => {
    const map = apply(
      emptyMap(),
      { type: 'floor', tiles: [at(5, 5)], kind: null },
      { type: 'wall', tiles: [at(7, 5)], kind: 'brick' },
      desk(1, 1),
    );
    expect(refusal(map, desk(9, 1))).toBe('Não cabe: passa da borda do mapa.');
    expect(refusal(map, desk(-1, 1))).toBe('Não cabe: passa da borda do mapa.');
    expect(refusal(map, desk(1, 7, 1))).toBe('Não cabe: passa da borda do mapa.');
    expect(refusal(map, desk(4, 5))).toBe('Não cabe: falta piso.');
    expect(refusal(map, desk(6, 5))).toBe('Não cabe: há uma parede.');
    expect(refusal(map, desk(2, 1))).toBe('Não cabe: já há um móvel aqui.');
  });

  it('o ponto de entrada aceita cadeira e tapete, mas não o que bloqueia a passagem', () => {
    const map = emptyMap();
    expect(refusal(map, desk(8, 7))).toBe('Não cabe: é o ponto de entrada.');
    apply(map, { type: 'place', kind: 'chair', x: 9, y: 7, rotation: 0 });
    apply(map, { type: 'place', kind: 'rug', x: 7, y: 6, rotation: 0 });
  });

  it('o tapete fica embaixo: pode vir antes ou depois do móvel, mas não sobre outro tapete', () => {
    const rug: MapEdit = { type: 'place', kind: 'rug', x: 1, y: 1, rotation: 0 };
    const map = apply(emptyMap(), rug, desk(1, 1));
    apply(emptyMap(), desk(1, 1), rug);
    expect(refusal(map, { ...rug, x: 3 } as MapEdit)).toBe('Não cabe: já há um tapete aqui.');
  });

  it('move e gira sem contar o próprio lugar, e mantém o id', () => {
    const map = apply(
      emptyMap(),
      desk(1, 1),
      desk(5, 1),
      { type: 'move', id: 'f1', x: 2, y: 1, rotation: 0 },
      { type: 'move', id: 'f1', x: 2, y: 1, rotation: 1 },
    );
    expect(map.furniture[0]).toEqual({ id: 'f1', kind: 'desk', x: 2, y: 1, rotation: 1 });
    expect(refusal(map, { type: 'move', id: 'f1', x: 4, y: 1, rotation: 0 })).toContain('móvel');
    expect(refusal(map, { type: 'move', id: 'nada', x: 4, y: 1, rotation: 0 })).toBe(
      'Este móvel não existe mais.',
    );
    const same = applyEdit(map, { type: 'move', id: 'f1', x: 2, y: 1, rotation: 1 });
    expect('map' in same && same.map).toBe(map);
  });

  it('apaga', () => {
    const map = apply(emptyMap(), desk(1, 1), desk(4, 1), { type: 'remove', id: 'f1' });
    expect(map.furniture.map((f) => f.id)).toEqual(['f2']);
    expect(refusal(map, { type: 'remove', id: 'f1' })).toBe('Este móvel não existe mais.');
  });

  it('para no limite de 2.000', () => {
    const furniture = Array.from({ length: 2_000 }, (_, i): FurnitureInstance => {
      return { id: `f${i + 1}`, kind: 'chair', x: i % 9, y: 0, rotation: 0 };
    });
    expect(refusal(emptyMap({ furniture }), desk(1, 3))).toBe('O mapa já tem 2.000 móveis.');
  });
});

describe('salas', () => {
  it('cria, renomeia e troca o tipo com o mesmo id e os mesmos tiles', () => {
    const map = apply(
      emptyMap(),
      room('a', '  Sala Um  '),
      { type: 'zone-tiles', zoneId: 'a', tiles: [at(1, 1)], inside: true },
      { type: 'zone', zone: { id: 'a', name: 'Sala Dois', kind: 'OPEN' } },
    );
    expect(map.zones).toEqual([{ id: 'a', name: 'Sala Dois', kind: 'OPEN', tiles: [index(1, 1)] }]);
  });

  it('recusa nome vazio, nome longo e id fora do padrão', () => {
    expect(refusal(emptyMap(), room('a', '   '))).toBe('Dê um nome à sala, de até 40 letras.');
    expect(refusal(emptyMap(), room('a', 'x'.repeat(41)))).toBe(
      'Dê um nome à sala, de até 40 letras.',
    );
    expect(refusal(emptyMap(), room('Sala A'))).toBe('Esta sala não pode ser criada.');
  });

  it('para no limite de 64', () => {
    const edits = Array.from({ length: 64 }, (_, i) => room(`z${i}`));
    const map = apply(emptyMap(), ...edits);
    expect(refusal(map, room('mais-uma'))).toBe('O mapa já tem 64 salas.');
    apply(map, room('z3', 'Renomear ainda vale'));
  });

  it('pinta, tira e passa um tile de uma sala para outra', () => {
    const paint = (zoneId: string, inside: boolean, ...tiles: TilePos[]): MapEdit => ({
      type: 'zone-tiles',
      zoneId,
      tiles,
      inside,
    });
    let map = apply(
      emptyMap(),
      room('a'),
      room('b'),
      paint('a', true, at(3, 1), at(1, 1), at(1, 1), at(2, 1)),
      paint('b', true, at(3, 1)),
    );
    expect(map.zones.map((z) => z.tiles)).toEqual([[index(1, 1), index(2, 1)], [index(3, 1)]]);
    map = apply(map, paint('a', false, at(1, 1), at(3, 1)));
    expect(map.zones.map((z) => z.tiles)).toEqual([[index(2, 1)], [index(3, 1)]]);
    expect(refusal(map, paint('nada', true, at(1, 1)))).toBe('Esta sala não existe mais.');
  });

  it('não pinta parede nem tile sem piso; o resto do pedido vale', () => {
    const map = apply(
      emptyMap(),
      room('a'),
      { type: 'wall', tiles: [at(1, 1)], kind: 'glass' },
      { type: 'floor', tiles: [at(2, 1)], kind: null },
      { type: 'zone-tiles', zoneId: 'a', tiles: [at(1, 1), at(2, 1), at(3, 1)], inside: true },
    );
    expect(map.zones[0]!.tiles).toEqual([index(3, 1)]);
    const only = (tile: TilePos): MapEdit => ({
      type: 'zone-tiles',
      zoneId: 'a',
      tiles: [tile],
      inside: true,
    });
    expect(refusal(map, only(at(1, 1)))).toBe('Uma sala só cobre piso livre de paredes.');
    expect(refusal(map, only(at(2, 1)))).toBe('Uma sala só cobre piso livre de paredes.');
  });

  it('apaga a sala, e não o que está nela', () => {
    const map = apply(emptyMap(), room('a'), desk(1, 1), { type: 'remove-zone', zoneId: 'a' });
    expect(map.zones).toEqual([]);
    expect(map.furniture).toHaveLength(1);
    expect(refusal(map, { type: 'remove-zone', zoneId: 'a' })).toBe('Esta sala não existe mais.');
  });
});

describe('ponto de entrada', () => {
  it('muda para um tile livre e recusa os outros', () => {
    const map = apply(emptyMap(), desk(1, 1), { type: 'spawn', tile: at(4, 4) });
    expect(map.spawn).toEqual(at(4, 4));
    const message = 'A entrada precisa de um tile livre, com piso.';
    expect(refusal(map, { type: 'spawn', tile: at(1, 1) })).toBe(message);
    expect(refusal(map, { type: 'spawn', tile: at(10, 1) })).toBe('Fora do mapa.');
    const holes = apply(map, { type: 'floor', tiles: [at(6, 6)], kind: null });
    expect(refusal(holes, { type: 'spawn', tile: at(6, 6) })).toBe(message);
  });
});

// ------------------------------------------------------------------ sequência aleatória

/** Gerador com semente (mulberry32): uma falha se repete igual. */
function seeded(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (max: number) => Math.floor(next() * max);
  const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
  return { next, int, pick };
}

function randomEdit(map: OfficeMapData, r: ReturnType<typeof seeded>): MapEdit {
  // De propósito, às vezes um pouco fora do mapa.
  const tile = () => at(r.int(map.width + 2) - 1, r.int(map.height + 2) - 1);
  const rect = () => {
    const { x, y } = tile();
    const w = 1 + r.int(4);
    const h = 1 + r.int(4);
    return Array.from({ length: w * h }, (_, i) => at(x + (i % w), y + Math.floor(i / w)));
  };
  const rotation = () => r.pick([0, 1, 2, 3] as const);
  const furnitureId = () => (map.furniture.length ? r.pick(map.furniture).id : 'nenhum');
  const zoneId = () => (map.zones.length ? r.pick(map.zones).id : 'nenhuma');
  const type = r.pick([
    'floor',
    'floor',
    'wall',
    'wall',
    'place',
    'place',
    'place',
    'move',
    'remove',
    'zone',
    'zone-tiles',
    'zone-tiles',
    'zone-tiles',
    'remove-zone',
    'spawn',
  ] as const);
  switch (type) {
    case 'floor':
      return { type, tiles: rect(), kind: r.next() < 0.4 ? null : r.pick(FLOOR_KINDS) };
    case 'wall':
      return { type, tiles: rect(), kind: r.next() < 0.3 ? null : r.pick(WALL_KINDS) };
    case 'place':
      return { type, kind: r.pick(FURNITURE_KINDS), ...tile(), rotation: rotation() };
    case 'move':
      return { type, id: furnitureId(), ...tile(), rotation: rotation() };
    case 'remove':
      return { type, id: furnitureId() };
    case 'zone':
      return {
        type,
        zone: {
          id: `z${r.int(8)}`,
          name: r.pick(['Sala', ' Foco ', '']),
          kind: r.pick(ZONE_KINDS),
        },
      };
    case 'zone-tiles':
      return { type, zoneId: zoneId(), tiles: rect(), inside: r.next() < 0.75 };
    case 'remove-zone':
      return { type, zoneId: zoneId() };
    case 'spawn':
      return { type, tile: tile() };
  }
}

/** O que o editor garante além do schema: nada em cima de parede, e um móvel por tile sobre o tapete. */
function expectNoOverlap(map: OfficeMapData) {
  const layers = { rug: new Set<number>(), other: new Set<number>() };
  for (const f of map.furniture) {
    const layer = f.kind === 'rug' ? layers.rug : layers.other;
    for (const tile of furnitureFootprint(f)) {
      const i = tileIndex(map, tile);
      expect(map.walls[i], `${f.id} em cima de parede`).toBeNull();
      expect(layer.has(i), `${FURNITURE_CATALOG[f.kind].label} ${f.id} sobreposto`).toBe(false);
      layer.add(i);
    }
  }
}

describe('sequência aleatória', () => {
  it.each([
    ['escritório padrão', 20261222, createDefaultOfficeMap],
    ['sala vazia de 10 × 8', 42, emptyMap],
  ])('500 edições em %s (semente %i): o mapa é sempre válido', (_name, seed, start) => {
    const r = seeded(seed);
    let map: OfficeMapData = start();
    const accepted = new Set<string>();
    const refused = new Set<string>();
    for (let step = 1; step <= 500; step++) {
      const edit = randomEdit(map, r);
      const result = applyEdit(map, edit);
      if ('refused' in result) {
        refused.add(edit.type);
        continue;
      }
      if (result.map !== map) accepted.add(edit.type);
      map = result.map;
      const issues = officeMapSchema.safeParse(map).error?.issues ?? [];
      expect(issues, `passo ${step}: ${JSON.stringify(edit)}`).toEqual([]);
      expectNoOverlap(map);
    }
    // A sequência só prova algo se cada tipo de edição valeu ao menos uma vez.
    expect([...accepted].sort()).toEqual([
      'floor',
      'move',
      'place',
      'remove',
      'remove-zone',
      'spawn',
      'wall',
      'zone',
      'zone-tiles',
    ]);
    expect(refused.size).toBeGreaterThan(4);
  });
});
