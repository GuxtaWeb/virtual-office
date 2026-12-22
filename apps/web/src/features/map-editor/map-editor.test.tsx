// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { MapEditorGameOptions, MapPointerEvent } from '@vo/game';
import {
  createDefaultOfficeMap,
  DEFAULT_AVATAR,
  MEDIA_OFF,
  type OfficeMapData,
  type OfficeSnapshot,
  type PlayerState,
  type TilePos,
} from '@vo/shared';
import { StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeHud } from '@/components/office-hud';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import { api, ApiError } from '@/lib/api';
import { MapEditor } from './map-editor';

/** Motor falso: guarda o que recebeu e deixa o teste fazer o papel do ponteiro. */
const engine = vi.hoisted(() => ({
  create: vi.fn(),
  setMap: vi.fn(),
  setTool: vi.fn(),
  setZones: vi.fn(),
  setGhost: vi.fn(),
  setSelection: vi.fn(),
  setZoom: vi.fn(),
  destroy: vi.fn(),
}));
vi.mock('@vo/game', () => ({
  createMapEditorGame: engine.create,
  renderThumbnail: () => document.createElement('canvas'),
}));
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));

const apiMock = vi.mocked(api);
const map = createDefaultOfficeMap();
const at = (x: number, y: number): TilePos => ({ x, y });
const conflict = () => new ApiError(409, 'CONFLICT', 'Alguém salvou outra versão do mapa.');

beforeAll(() => {
  // O jsdom não tem `showModal`.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
});

beforeEach(() => {
  for (const mock of Object.values(engine)) mock.mockReset();
  engine.create.mockImplementation((_options: MapEditorGameOptions) => Promise.resolve(engine));
  apiMock.mockReset();
});

afterEach(cleanup);

function snapshotOf(version: number, data: OfficeMapData = map): OfficeSnapshot {
  return {
    office: { id: 'escritorio', name: 'Escritório Demo' },
    mapVersion: version,
    map: data,
    selfUserId: 'ana',
    players: [],
    lockedZoneIds: [],
    serverTime: 0,
  };
}

const ana: PlayerState = {
  userId: 'ana',
  displayName: 'Ana',
  avatar: DEFAULT_AVATAR,
  role: 'OWNER',
  move: { from: at(20, 18), path: [], startedAt: 0, direction: 'SE' },
  connected: true,
  media: MEDIA_OFF,
};

async function openEditor(initial: Partial<OfficeSession> = {}) {
  const onClose = vi.fn();
  const tree = (overrides: Partial<OfficeSession>) => (
    <StrictMode>
      <FakeOfficeSessionProvider
        session={createFakeOfficeSession({
          snapshot: snapshotOf(3),
          selfUserId: 'ana',
          players: new Map([['ana', ana]]),
          ...overrides,
        })}
      >
        <MapEditor onClose={onClose} />
        <OfficeHud />
        <input aria-label="Mensagem" />
      </FakeOfficeSessionProvider>
    </StrictMode>
  );
  const view = render(tree(initial));
  await waitFor(() => expect(engine.setMap).toHaveBeenCalled());
  return {
    onClose,
    update: (overrides: Partial<OfficeSession>) => view.rerender(tree(overrides)),
    unmount: view.unmount,
  };
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const click = (name: string) => fireEvent.click(button(name));
const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const key = (init: KeyboardEventInit, target: Element = document.body) =>
  fireEvent.keyDown(target, init);

function send(phase: MapPointerEvent['phase'], tile: TilePos | null, extra = {}) {
  const options = engine.create.mock.lastCall![0] as MapEditorGameOptions;
  const path = tile && phase !== 'up' ? [tile] : [];
  act(() =>
    options.onPointer?.({ phase, tile, path, furnitureId: null, shiftKey: false, ...extra }),
  );
}
function drag(...tiles: TilePos[]) {
  send('down', tiles[0]!);
  for (const tile of tiles.slice(1)) send('move', tile);
  send('up', tiles.at(-1)!);
}
/** O último mapa que o motor recebeu: é o que está na tela. */
const shown = () => engine.setMap.mock.lastCall![0] as OfficeMapData;
const index = (x: number, y: number) => y * map.width + x;

function erectWall() {
  openTab('Paredes');
  click('Tijolo');
  drag(at(16, 17), at(17, 17));
}

describe('MapEditor', () => {
  it('abre no lugar onde a pessoa está, uma vez só, e fecha destruindo o motor', async () => {
    const { onClose, unmount } = await openEditor();
    expect(screen.getByRole('region', { name: 'Editor de mapa' })).toBeTruthy();
    expect(engine.create).toHaveBeenCalledOnce();
    expect(engine.create.mock.lastCall![0]).toMatchObject({ map, center: at(20, 18) });
    click('Fechar');
    expect(onClose).toHaveBeenCalledOnce();
    unmount();
    expect(engine.destroy).toHaveBeenCalledOnce();
  });

  it('sem a pessoa na lista, abre no ponto de entrada', async () => {
    await openEditor({ players: new Map() });
    expect(engine.create.mock.lastCall![0]).toMatchObject({ center: map.spawn });
  });

  it('tem as quatro abas, com os nomes do catálogo', async () => {
    await openEditor();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Piso',
      'Paredes',
      'Móveis',
      'Salas',
    ]);
    for (const name of ['Madeira', 'Cimento', 'Apagar', 'Ponto de entrada']) button(name);
    openTab('Paredes');
    for (const name of ['Parede lisa', 'Vidro', 'Tijolo', 'Apagar']) button(name);
    openTab('Móveis');
    for (const name of ['Mesa', 'Tapete', 'Girar', 'Apagar']) button(name);
    openTab('Salas');
    for (const name of [/Sala Aurora/, /Recepção/]) screen.getByRole('button', { name });
  });

  it('pinta, desfaz e refaz por botão e por tecla', async () => {
    await openEditor();
    expect(button('Desfazer').disabled).toBe(true);
    erectWall();
    expect(shown().walls[index(17, 17)]).toBe('brick');
    click('Desfazer');
    expect(shown().walls[index(17, 17)]).toBeNull();
    click('Refazer');
    expect(shown().walls[index(17, 17)]).toBe('brick');

    key({ key: 'z', ctrlKey: true });
    expect(shown().walls[index(17, 17)]).toBeNull();
    key({ key: 'y', ctrlKey: true });
    expect(shown().walls[index(17, 17)]).toBe('brick');
    key({ key: 'z', ctrlKey: true });
    key({ key: 'Z', ctrlKey: true, shiftKey: true });
    expect(shown().walls[index(17, 17)]).toBe('brick');
  });

  it('põe, gira e apaga móvel; as teclas não agem enquanto a pessoa digita', async () => {
    await openEditor();
    openTab('Móveis');
    click('Mesa');
    send('move', at(16, 17));
    expect(engine.setGhost).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'desk', x: 16, y: 17, rotation: 0, fits: true }),
    );
    key({ key: 'r' });
    expect(engine.setGhost).toHaveBeenLastCalledWith(expect.objectContaining({ rotation: 1 }));
    drag(at(16, 17));
    const placed = shown().furniture.at(-1)!;
    expect(placed).toMatchObject({ kind: 'desk', x: 16, y: 17, rotation: 1 });

    key({ key: 'Escape' });
    drag(at(16, 17));
    expect(engine.setSelection).toHaveBeenLastCalledWith(placed.id);
    const chat = screen.getByRole('textbox', { name: 'Mensagem' });
    for (const init of [{ key: 'r' }, { key: 'Delete' }, { key: 'z', ctrlKey: true }]) {
      key(init, chat);
    }
    expect(shown().furniture.at(-1)).toEqual(placed);
    key({ key: 'Delete' });
    expect(shown().furniture).toHaveLength(map.furniture.length);
  });

  it('diz por que a edição não vale', async () => {
    await openEditor();
    openTab('Paredes');
    drag(map.spawn);
    expect(screen.getByText(/Este é o ponto de entrada/)).toBeTruthy();
    expect(button('Desfazer').disabled).toBe(true);
  });

  it('cria uma sala, pinta, renomeia mantendo o id e apaga', async () => {
    await openEditor();
    openTab('Salas');
    expect(engine.setZones.mock.lastCall![0]).toHaveLength(5);
    fireEvent.change(screen.getByRole('textbox', { name: 'Nome da nova sala' }), {
      target: { value: 'Sala <b>Nova</b>' },
    });
    click('Criar sala');
    drag(at(16, 17), at(17, 17)); // sai da Recepção
    const zone = shown().zones.at(-1)!;
    expect(zone).toMatchObject({ name: 'Sala <b>Nova</b>', kind: 'PRIVATE' });
    expect(zone.tiles).toEqual([index(16, 17), index(17, 17)]);
    expect(screen.getByText('Sala <b>Nova</b>')).toBeTruthy(); // texto, e não HTML

    const name = screen.getByRole('textbox', { name: 'Nome da sala' });
    fireEvent.change(name, { target: { value: 'Foco' } });
    expect(shown().zones.at(-1)!.name).toBe('Sala <b>Nova</b>'); // só ao terminar
    fireEvent.blur(name);
    expect(shown().zones.at(-1)).toEqual({ ...zone, name: 'Foco' });
    const kind = within(screen.getByRole('group', { name: 'Tipo da sala' }));
    fireEvent.click(kind.getByRole('button', { name: 'Aberta' }));
    expect(shown().zones.at(-1)!.kind).toBe('OPEN');

    click('Apagar');
    expect(shown().zones.map((z) => z.id)).toEqual(map.zones.map((z) => z.id));
    openTab('Piso');
    expect(engine.setZones).toHaveBeenLastCalledWith([]);
  });
});

describe('salvar', () => {
  it('só com mudança; depois continua no editor, com a versão nova como base', async () => {
    const { onClose } = await openEditor();
    expect(button('Salvar').disabled).toBe(true);
    erectWall();
    apiMock.mockResolvedValueOnce({ mapVersion: 4 });
    click('Salvar');
    await screen.findByText('Tudo salvo');
    expect(apiMock).toHaveBeenCalledExactlyOnceWith('/offices/escritorio/map', {
      method: 'PUT',
      body: { baseVersion: 3, map: shown() },
    });
    expect(button('Salvar').disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();

    drag(at(18, 17));
    apiMock.mockResolvedValueOnce({ mapVersion: 5 });
    click('Salvar');
    await screen.findByText('Tudo salvo');
    expect(apiMock.mock.lastCall![1]).toMatchObject({ body: { baseVersion: 4 } });
  });

  it('erro: diz qual foi e deixa tentar de novo', async () => {
    await openEditor();
    erectWall();
    apiMock.mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'x'));
    click('Salvar');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Você não pode mais editar o mapa deste escritório.',
    );
    expect(button('Salvar').disabled).toBe(false);
  });

  const theirs = { ...map, spawn: at(20, 20) };

  it('conflito: "Abrir a versão nova" troca o mapa pelo da outra pessoa', async () => {
    await openEditor();
    erectWall();
    apiMock.mockRejectedValueOnce(conflict());
    apiMock.mockResolvedValueOnce({ mapVersion: 7, map: theirs });
    click('Salvar');
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Alguém salvou outra versão enquanto você editava',
    });
    expect(apiMock).toHaveBeenLastCalledWith('/offices/escritorio');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abrir a versão nova' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(shown()).toBe(theirs);
    expect(button('Salvar').disabled).toBe(true);
    expect(button('Desfazer').disabled).toBe(true);
  });

  it('conflito: "Salvar a minha por cima" salva sobre a versão que a pessoa viu', async () => {
    await openEditor();
    erectWall();
    const mine = shown();
    apiMock.mockRejectedValueOnce(conflict());
    apiMock.mockResolvedValueOnce({ mapVersion: 7, map: theirs });
    click('Salvar');
    await screen.findByRole('alertdialog');
    apiMock.mockResolvedValueOnce({ mapVersion: 8 });
    click('Salvar a minha por cima');
    await screen.findByText('Tudo salvo');
    expect(apiMock.mock.lastCall![1]).toEqual({
      method: 'PUT',
      body: { baseVersion: 7, map: mine },
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(shown()).toBe(mine);
  });

  it('conflito de novo ao salvar por cima: pergunta outra vez, sobre a versão mais nova', async () => {
    await openEditor();
    erectWall();
    for (const version of [7, 9]) {
      apiMock.mockRejectedValueOnce(conflict());
      apiMock.mockResolvedValueOnce({ mapVersion: version, map: theirs });
    }
    click('Salvar');
    await screen.findByRole('alertdialog');
    click('Salvar a minha por cima');
    await waitFor(() => expect(apiMock).toHaveBeenCalledTimes(4));
    await screen.findByRole('alertdialog');
    apiMock.mockResolvedValueOnce({ mapVersion: 10 });
    click('Salvar a minha por cima');
    await screen.findByText('Tudo salvo');
    expect(apiMock.mock.lastCall![1]).toMatchObject({ body: { baseVersion: 9 } });
  });

  it('conflito com o meu próprio envio, cuja resposta se perdeu: está salvo', async () => {
    await openEditor();
    erectWall();
    apiMock.mockRejectedValueOnce(new ApiError(0, 'INTERNAL', 'Sem rede.'));
    click('Salvar');
    await screen.findByText('Sem rede.');
    apiMock.mockRejectedValueOnce(conflict());
    apiMock.mockResolvedValueOnce({ mapVersion: 4, map: structuredClone(shown()) });
    click('Salvar');
    await screen.findByText('Tudo salvo');
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('outra pessoa salva com o editor aberto', () => {
  const theirs = { ...map, spawn: at(20, 20) };

  it('sem mudanças aqui: passa para a versão nova sozinho', async () => {
    const editor = await openEditor();
    editor.update({ snapshot: snapshotOf(4, theirs) });
    expect(shown()).toBe(theirs);
    expect(screen.getByText(/Outra pessoa salvou o mapa/)).toBeTruthy();
    erectWall();
    apiMock.mockResolvedValueOnce({ mapVersion: 5 });
    click('Salvar');
    await screen.findByText('Tudo salvo');
    expect(apiMock.mock.lastCall![1]).toMatchObject({ body: { baseVersion: 4 } });
  });

  it('com mudanças: não mexe nelas e avisa', async () => {
    const editor = await openEditor();
    erectWall();
    const mine = shown();
    editor.update({ snapshot: snapshotOf(4, theirs) });
    expect(shown()).toBe(mine);
    expect(screen.getByText(/Ao salvar, você escolhe qual fica/)).toBeTruthy();
  });

  it('o aviso do meu próprio salvamento, antes ou depois da resposta, não muda nada', async () => {
    const editor = await openEditor();
    erectWall();
    const mine = shown();
    let answer!: (value: { mapVersion: number }) => void;
    apiMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    click('Salvar');
    editor.update({ snapshot: snapshotOf(4, structuredClone(mine)) });
    await act(async () => answer({ mapVersion: 4 }));
    expect(screen.getByText('Tudo salvo')).toBeTruthy();
    expect(shown()).toBe(mine);
    expect(button('Desfazer').disabled).toBe(false);
    expect(screen.queryByText(/Outra pessoa/)).toBeNull();
  });
});

describe('sair com mudanças por salvar', () => {
  it('Fechar pergunta antes; "Continuar editando" fica, "Descartar e sair" sai', async () => {
    const { onClose } = await openEditor();
    erectWall();
    click('Fechar');
    expect(onClose).not.toHaveBeenCalled();
    screen.getByRole('alertdialog', { name: 'Sair sem salvar?' });
    click('Continuar editando');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    click('Fechar');
    click('Descartar e sair');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('Fechar durante o envio: sai sozinho quando salva; se não salvou, a pergunta fica', async () => {
    const { onClose } = await openEditor();
    let answer!: { save(value: { mapVersion: number }): void; fail(error: Error): void };
    apiMock.mockImplementation(() => new Promise((save, fail) => (answer = { save, fail })));
    erectWall();
    click('Salvar');
    click('Fechar');
    await act(async () => answer.fail(new ApiError(500, 'INTERNAL', 'Erro no servidor.')));
    expect(onClose).not.toHaveBeenCalled();
    screen.getByRole('alertdialog', { name: 'Sair sem salvar?' });
    click('Continuar editando');

    click('Salvar');
    click('Fechar');
    await act(async () => answer.save({ mapVersion: 4 }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('recarregar ou fechar a aba: o navegador pergunta, e só com mudanças', async () => {
    await openEditor();
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    erectWall();
    expect(leave()).toBe(true);
    click('Desfazer');
    expect(leave()).toBe(false);
  });

  // O HUD de verdade: se o nome de uma saída mudar, este teste avisa.
  it.each([
    ['link', 'Escritórios'],
    ['link', 'Pessoas'],
    ['link', 'Seu avatar'],
    ['button', 'Sair'],
  ] as const)('o %s "%s" do HUD pergunta antes', async (role, name) => {
    await openEditor();
    const exit = screen.getByRole(role, { name });
    const followed = vi.fn((event: Event) => event.preventDefault());
    exit.addEventListener('click', followed);
    erectWall();
    fireEvent.click(exit);
    expect(followed).not.toHaveBeenCalled();
    screen.getByRole('alertdialog', { name: 'Sair sem salvar?' });
    if (name === 'Sair') return; // confirmar chamaria a API para encerrar a sessão
    click('Descartar e sair');
    expect(followed).toHaveBeenCalledOnce();
  });

  it('com a pergunta na tela, as teclas do editor não agem', async () => {
    await openEditor();
    erectWall();
    click('Fechar');
    key({ key: 'z', ctrlKey: true });
    expect(shown().walls[index(17, 17)]).toBe('brick');
  });
});
