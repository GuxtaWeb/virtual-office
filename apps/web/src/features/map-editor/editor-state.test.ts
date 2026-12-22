import type { OfficeMapData, TilePos } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import {
  createEditorState,
  currentMap,
  ghostOf,
  isDirty,
  reduceEditor,
  sameMap,
  type EditorAction,
  type EditorState,
} from './editor-state';

const at = (x: number, y: number): TilePos => ({ x, y });
const index = (x: number, y: number) => y * 10 + x;

function emptyMap(): OfficeMapData {
  return {
    schemaVersion: 1,
    width: 10,
    height: 8,
    floor: new Array(80).fill('wood'),
    walls: new Array(80).fill(null),
    furniture: [
      { id: 'f1', kind: 'desk', x: 1, y: 1, rotation: 0 },
      { id: 'f2', kind: 'rug', x: 4, y: 4, rotation: 0 },
    ],
    zones: [{ id: 'foco', name: 'Foco', kind: 'PRIVATE', tiles: [index(8, 1), index(9, 1)] }],
    spawn: at(9, 7),
  };
}

const start = () => createEditorState(emptyMap(), 3);
const run = (state: EditorState, ...actions: EditorAction[]) => actions.reduce(reduceEditor, state);

type Pointer = Extract<EditorAction, { type: 'pointer' }>['event'];
const pointer = (phase: Pointer['phase'], tile: TilePos | null, extra: Partial<Pointer> = {}) =>
  ({
    type: 'pointer',
    event: { phase, tile, path: tile ? [tile] : [], furnitureId: null, shiftKey: false, ...extra },
  }) satisfies EditorAction;
/** Aperta, passa pelos tiles e solta. */
const drag = (tiles: TilePos[], extra: Partial<Pointer> = {}) => [
  pointer('down', tiles[0]!, extra),
  ...tiles.slice(1).map((tile) => pointer('move', tile, extra)),
  pointer('up', tiles.at(-1)!, { ...extra, path: [] }),
];

describe('pintura', () => {
  const brick: EditorAction[] = [
    { type: 'tab', tab: 'walls' },
    { type: 'wall-tool', tool: 'brick' },
  ];

  it('o mapa muda durante o arrasto, e o arrasto inteiro é um passo só', () => {
    let state = run(start(), ...brick, pointer('down', at(1, 4)), pointer('move', at(2, 4)));
    expect(currentMap(state).walls[index(2, 4)]).toBe('brick');
    expect(state.history.past).toHaveLength(0);
    state = run(state, pointer('move', at(3, 4)), pointer('up', at(3, 4)));
    expect(state.history.past).toHaveLength(1);
    state = run(state, { type: 'undo' });
    expect(currentMap(state)).toEqual(emptyMap());
    state = run(state, { type: 'redo' });
    expect(currentMap(state).walls.filter(Boolean)).toHaveLength(3);
  });

  it('com Shift, preenche o retângulo do começo até o ponteiro, e só ele', () => {
    const shift = { shiftKey: true };
    const state = run(start(), ...brick, ...drag([at(7, 5), at(9, 3), at(8, 6)], shift));
    const walls = currentMap(state).walls.flatMap((kind, i) => (kind ? [i] : []));
    expect(walls).toEqual([index(7, 5), index(8, 5), index(7, 6), index(8, 6)]);
    expect(state.history.past).toHaveLength(1);
  });

  it('começou com Shift, continua retângulo mesmo se a tecla soltar', () => {
    const state = run(
      start(),
      ...brick,
      pointer('down', at(7, 5), { shiftKey: true }),
      pointer('move', at(8, 6)),
      pointer('up', at(8, 6)),
    );
    expect(currentMap(state).walls.filter(Boolean)).toHaveLength(4);
  });

  it('Esc e o gesto cancelado desistem do arrasto', () => {
    for (const stop of [{ type: 'escape' } as const, pointer('cancel', null)]) {
      const state = run(
        start(),
        ...brick,
        pointer('down', at(5, 5)),
        stop,
        pointer('up', at(5, 5)),
      );
      expect(currentMap(state)).toEqual(emptyMap());
      expect(state.history.past).toHaveLength(0);
    }
  });

  it('desfazer no meio do arrasto só desiste dele', () => {
    let state = run(start(), ...brick, ...drag([at(5, 6)]));
    state = run(state, pointer('down', at(6, 6)), { type: 'undo' });
    expect(currentMap(state).walls[index(5, 6)]).toBe('brick');
    expect(currentMap(state).walls[index(6, 6)]).toBeNull();
  });

  it('avisa quando não dá, e o aviso some na próxima edição', () => {
    let state = run(start(), ...brick, ...drag([at(1, 1)]));
    expect(state.message?.text).toContain('Há um móvel aqui');
    expect(state.history.past).toHaveLength(0);
    state = run(state, ...drag([at(7, 7)]));
    expect(state.message).toBeNull();
  });

  it('apaga parede e piso com a ferramenta Apagar', () => {
    let state = run(start(), ...brick, ...drag([at(5, 6), at(6, 6)]));
    state = run(state, { type: 'wall-tool', tool: 'erase' }, ...drag([at(5, 6)]));
    expect(currentMap(state).walls.filter(Boolean)).toHaveLength(1);
    state = run(
      state,
      { type: 'tab', tab: 'floor' },
      { type: 'floor-tool', tool: 'erase' },
      ...drag([at(0, 0)]),
    );
    expect(currentMap(state).floor[0]).toBeNull();
  });

  it('muda o ponto de entrada com um clique', () => {
    const state = run(
      start(),
      { type: 'floor-tool', tool: 'spawn' },
      ...drag([at(0, 0), at(1, 0)]),
    );
    expect(currentMap(state).spawn).toEqual(at(0, 0));
    expect(state.history.past).toHaveLength(1);
  });
});

describe('móveis', () => {
  const furniture: EditorAction = { type: 'tab', tab: 'furniture' };
  const chair: EditorAction = { type: 'place-kind', kind: 'chair' };

  it('a prévia segue o ponteiro, diz se cabe e gira com R', () => {
    let state = run(start(), furniture, { type: 'place-kind', kind: 'desk' });
    expect(ghostOf(state)).toBeNull();
    state = run(state, pointer('move', at(1, 1)));
    expect(ghostOf(state)).toMatchObject({ kind: 'desk', x: 1, y: 1, rotation: 0, fits: false });
    state = run(state, pointer('move', at(5, 1)), { type: 'rotate' });
    expect(ghostOf(state)).toEqual({
      kind: 'desk',
      x: 5,
      y: 1,
      rotation: 1,
      fits: true,
      movingId: null,
    });
    state = run(state, pointer('move', null));
    expect(ghostOf(state)).toBeNull();
  });

  it('põe no clique e continua com o mesmo móvel na mão', () => {
    const state = run(start(), furniture, chair, ...drag([at(5, 1)]), ...drag([at(6, 1)]));
    expect(currentMap(state).furniture.slice(2)).toEqual([
      { id: 'f3', kind: 'chair', x: 5, y: 1, rotation: 0 },
      { id: 'f4', kind: 'chair', x: 6, y: 1, rotation: 0 },
    ]);
    expect(state.placing).toBe('chair');
    expect(state.history.past).toHaveLength(2);
  });

  it('onde não cabe: seleciona o móvel que está lá ou diz por quê', () => {
    let state = run(start(), furniture, chair, ...drag([at(2, 1)]));
    expect(state).toMatchObject({ placing: null, selectedId: 'f1', message: null });
    state = run(
      start(),
      { type: 'tab', tab: 'floor' },
      { type: 'floor-tool', tool: 'erase' },
      ...drag([at(0, 7)]),
      furniture,
      chair,
      ...drag([at(0, 7)]),
    );
    expect(state.message?.text).toBe('Não cabe: falta piso.');
    expect(state.placing).toBe('chair');
  });

  it('clicar seleciona pelo desenho ou pelo chão; clicar no vazio solta', () => {
    let state = run(start(), furniture, ...drag([at(0, 0)], { furnitureId: 'f1' }));
    expect(state.selectedId).toBe('f1');
    state = run(state, ...drag([at(5, 5)])); // o tapete não tem altura: vale o chão
    expect(state.selectedId).toBe('f2');
    state = run(state, ...drag([at(8, 6)]));
    expect(state.selectedId).toBeNull();
    expect(state.history.past).toHaveLength(0);
  });

  it('no mesmo tile, o móvel vem antes do tapete embaixo dele', () => {
    let state = run(start(), furniture, chair, ...drag([at(5, 5)]), { type: 'escape' });
    state = run(state, ...drag([at(5, 5)]));
    expect(state.selectedId).toBe('f3');
  });

  it('arrasta sem saltar para o ponteiro, com R no caminho; é um passo só', () => {
    // Agarra a mesa pelo segundo tile dela.
    let state = run(start(), furniture, pointer('down', at(2, 1)));
    expect(ghostOf(state)).toBeNull(); // só clicar não mexe
    state = run(state, pointer('move', at(6, 2)));
    expect(ghostOf(state)).toMatchObject({ x: 5, y: 2, fits: true, movingId: 'f1' });
    state = run(state, { type: 'rotate' }, pointer('up', at(6, 2)));
    expect(currentMap(state).furniture[0]).toEqual({
      id: 'f1',
      kind: 'desk',
      x: 5,
      y: 2,
      rotation: 1,
    });
    expect(state.history.past).toHaveLength(1);
    expect(state.selectedId).toBe('f1');
  });

  it('solto onde não cabe, volta para o lugar e diz por quê', () => {
    const state = run(start(), furniture, ...drag([at(1, 1), at(9, 1)]));
    expect(currentMap(state).furniture[0]).toMatchObject({ x: 1, y: 1 });
    expect(state.message?.text).toBe('Não cabe: passa da borda do mapa.');
    expect(state.history.past).toHaveLength(0);
  });

  it('gira o selecionado para a próxima posição que cabe, e apaga', () => {
    let state = run(start(), furniture, chair, ...drag([at(1, 2)]), { type: 'escape' });
    // Com a cadeira em (1, 2), a mesa não cabe de pé: a próxima posição é a de costas.
    state = run(state, ...drag([at(1, 1)]), { type: 'rotate' });
    expect(currentMap(state).furniture[0]!.rotation).toBe(2);
    state = run(state, { type: 'delete' });
    expect(currentMap(state).furniture.map((f) => f.id)).toEqual(['f2', 'f3']);
    expect(state.selectedId).toBeNull();
    state = run(state, { type: 'delete' });
    expect(state.history.past).toHaveLength(3);
  });

  it('Esc solta primeiro o móvel da mão, depois a seleção; trocar de aba solta tudo', () => {
    let state = run(start(), furniture, ...drag([at(1, 1)]), chair);
    expect(state.selectedId).toBeNull();
    state = run(state, { type: 'escape' });
    expect(state.placing).toBeNull();
    state = run(state, ...drag([at(1, 1)]), { type: 'escape' });
    expect(state.selectedId).toBeNull();
    state = run(state, chair, { type: 'tab', tab: 'zones' }, furniture);
    expect(state.placing).toBeNull();
  });
});

describe('salas', () => {
  const zones: EditorAction = { type: 'tab', tab: 'zones' };
  const create: EditorAction = {
    type: 'create-zone',
    zone: { id: 'nova', name: 'Nova', kind: 'OPEN' },
  };

  it('a sala criada já fica escolhida, pronta para pintar', () => {
    const state = run(start(), zones, create, ...drag([at(5, 6), at(6, 6)]));
    expect(state).toMatchObject({ zoneId: 'nova', zoneTool: 'paint' });
    expect(currentMap(state).zones[1]).toEqual({
      id: 'nova',
      name: 'Nova',
      kind: 'OPEN',
      tiles: [index(5, 6), index(6, 6)],
    });
    expect(state.history.past).toHaveLength(2);
  });

  it('tira tiles, renomeia e apaga', () => {
    let state = run(
      start(),
      zones,
      { type: 'select-zone', zoneId: 'foco' },
      { type: 'zone-tool', tool: 'erase' },
      ...drag([at(8, 1)]),
      { type: 'edit-zone', zone: { id: 'foco', name: 'Silêncio', kind: 'OPEN' } },
    );
    expect(currentMap(state).zones).toEqual([
      { id: 'foco', name: 'Silêncio', kind: 'OPEN', tiles: [index(9, 1)] },
    ]);
    state = run(state, { type: 'delete-zone' });
    expect(currentMap(state).zones).toEqual([]);
    expect(state.zoneId).toBeNull();
  });

  it('sem sala escolhida, clicar numa sala a escolhe; fora delas, explica', () => {
    let state = run(start(), zones, ...drag([at(8, 1)]));
    expect(state.zoneId).toBe('foco');
    state = run(start(), zones, ...drag([at(5, 6)]));
    expect(state.message?.text).toBe('Escolha ou crie uma sala primeiro.');
  });

  it('nome recusado não escolhe a sala que não existe', () => {
    const state = run(start(), zones, {
      type: 'create-zone',
      zone: { id: 'nova', name: '  ', kind: 'OPEN' },
    });
    expect(state.zoneId).toBeNull();
    expect(state.message?.text).toContain('Dê um nome');
  });
});

describe('salvar', () => {
  const paint = (tile: TilePos): EditorAction[] => [
    { type: 'floor-tool', tool: 'concrete' },
    ...drag([tile]),
  ];

  it('só tem mudança quando o mapa é diferente do salvo', () => {
    let state = start();
    expect(isDirty(state)).toBe(false);
    state = run(state, ...paint(at(0, 0)));
    expect(isDirty(state)).toBe(true);
    expect(isDirty(run(state, { type: 'undo' }))).toBe(false);
    // Repintar com o que estava antes também não é mudança.
    state = run(state, { type: 'floor-tool', tool: 'wood' }, ...drag([at(0, 0)]));
    expect(isDirty(state)).toBe(false);
  });

  it('um arrasto em andamento já é mudança', () => {
    const state = run(start(), { type: 'floor-tool', tool: 'concrete' }, pointer('down', at(0, 0)));
    expect(isDirty(state)).toBe(true);
  });

  it('salvo: a versão nova vira a base, e o que foi feito durante o envio continua por salvar', () => {
    let state = run(start(), ...paint(at(0, 0)));
    const sent = currentMap(state);
    state = run(state, ...paint(at(1, 0)), { type: 'saved', map: sent, version: 4 });
    expect(state.baseVersion).toBe(4);
    expect(isDirty(state)).toBe(true);
    expect(isDirty(run(state, { type: 'undo' }))).toBe(false);
  });

  it('abrir outra versão recomeça o desfazer e solta o que não existe mais', () => {
    let state = run(
      start(),
      ...paint(at(0, 0)),
      { type: 'tab', tab: 'furniture' },
      ...drag([at(1, 1)]),
    );
    const map = { ...emptyMap(), furniture: [] };
    state = run(state, { type: 'load', map, version: 9 });
    expect(state).toMatchObject({ baseVersion: 9, selectedId: null, tab: 'furniture' });
    expect(currentMap(state)).toBe(map);
    expect(isDirty(state)).toBe(false);
    expect(state.history.past).toHaveLength(0);
  });
});

describe('sameMap', () => {
  it('compara pelo conteúdo', () => {
    expect(sameMap(emptyMap(), emptyMap())).toBe(true);
    const changes: ((map: OfficeMapData) => void)[] = [
      (m) => (m.floor[3] = null),
      (m) => (m.walls[3] = 'glass'),
      (m) => (m.furniture[0]!.rotation = 1),
      (m) => m.furniture.pop(),
      (m) => (m.zones[0]!.name = 'Outra'),
      (m) => (m.zones[0]!.kind = 'OPEN'),
      (m) => m.zones[0]!.tiles.push(0),
      (m) => (m.spawn = at(0, 0)),
      (m) => (m.width = 8),
    ];
    for (const change of changes) {
      const map = emptyMap();
      change(map);
      expect(sameMap(emptyMap(), map), String(change)).toBe(false);
    }
  });
});
