// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TilePos } from '@vo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { OfficeSession } from '@/features/realtime';
import {
  createFakeOfficeMedia,
  createIdleOfficeMedia,
  fakeVideoFeed,
  MediaError,
  type OfficeMedia,
} from '@/features/voice';
import { apiErrorFromCode } from '@/lib/api';
import { AURORA, feeds, MAP, Office, officeSession, player } from './testing';
import { VideoControls } from './video-controls';

afterEach(cleanup);

function renderControls(media: OfficeMedia, session: OfficeSession = officeSession()) {
  const ui = (nextMedia: OfficeMedia, nextSession: OfficeSession) => (
    <Office media={nextMedia} session={nextSession}>
      <VideoControls />
    </Office>
  );
  const view = render(ui(media, session));
  return {
    ...view,
    update: (nextMedia: OfficeMedia, nextSession = session) =>
      view.rerender(ui(nextMedia, nextSession)),
  };
}

const button = (name: string) => screen.queryByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => act(async () => fireEvent.click(button(name)!));
const alert = () => screen.queryByRole('alert')?.textContent ?? null;
const on = feeds({ camera: fakeVideoFeed('cam-ana'), screen: fakeVideoFeed('tela-ana') });
const inAurora = (session: Partial<OfficeSession> = {}) =>
  officeSession({ selfZoneId: 'meeting-a', ...session });

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

describe('câmera', () => {
  it('liga e desliga, e o botão mostra como ela está', async () => {
    const setCamera = vi.fn(async () => {});
    const view = renderControls(createFakeOfficeMedia({ setCamera }));
    expect(button('Ligar câmera')!.getAttribute('aria-pressed')).toBe('false');
    await press('Ligar câmera');
    expect(setCamera).toHaveBeenLastCalledWith(true);

    view.update(createFakeOfficeMedia({ setCamera, self: on }));
    expect(button('Ligar câmera')).toBeNull();
    expect(button('Desligar câmera')!.getAttribute('aria-pressed')).toBe('true');
    await press('Desligar câmera');
    expect(setCamera).toHaveBeenLastCalledWith(false);
  });

  it('enquanto o navegador pede permissão, clicar de novo não repete o pedido', async () => {
    const asking = deferred();
    const setCamera = vi.fn(() => asking.promise);
    renderControls(createFakeOfficeMedia({ setCamera }));
    await press('Ligar câmera');
    expect(button('Ligar câmera')!.getAttribute('aria-busy')).toBe('true');
    await press('Ligar câmera');
    expect(setCamera).toHaveBeenCalledTimes(1);

    await act(async () => asking.resolve());
    await press('Ligar câmera');
    expect(setCamera).toHaveBeenCalledTimes(2);
  });

  it('a falha aparece com o que fazer, fecha no "×" e some na próxima tentativa', async () => {
    const denied = new MediaError('denied', 'Libere a câmera no cadeado da barra de endereço.');
    const setCamera = vi.fn<OfficeMedia['setCamera']>();
    setCamera.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied).mockResolvedValueOnce();
    renderControls(createFakeOfficeMedia({ setCamera }));
    await press('Ligar câmera');
    expect(alert()).toBe('Libere a câmera no cadeado da barra de endereço.');
    await press('Fechar aviso');
    expect(alert()).toBeNull();

    await press('Ligar câmera');
    expect(alert()).toBeTruthy();
    await press('Ligar câmera');
    expect(alert()).toBeNull();
  });

  it('antes de a voz conectar, o aviso é o da própria mídia', async () => {
    renderControls(createIdleOfficeMedia());
    await press('Ligar câmera');
    expect(alert()).toBe('A voz ainda não está conectada. Aguarde.');
  });

  it('um erro inesperado não mostra texto técnico', async () => {
    const setCamera = () => Promise.reject(new TypeError('x is not a function'));
    renderControls(createFakeOfficeMedia({ setCamera }));
    await press('Ligar câmera');
    expect(alert()).toBe('Algo deu errado. Tente de novo em instantes.');
  });
});

describe('tela', () => {
  it('fora de uma sala privada, desabilitada e com o motivo no title', () => {
    renderControls(createFakeOfficeMedia());
    expect(button('Compartilhar tela')!.disabled).toBe(true);
    expect(button('Compartilhar tela')!.title).toMatch(/sala privada/);
  });

  it('na sala privada, compartilha e para', async () => {
    const setScreen = vi.fn(async () => {});
    const view = renderControls(createFakeOfficeMedia({ room: AURORA, setScreen }), inAurora());
    expect(button('Compartilhar tela')!.getAttribute('aria-pressed')).toBe('false');
    expect(button('Compartilhar tela')!.title).toBe('Compartilhar tela');
    await press('Compartilhar tela');
    expect(setScreen).toHaveBeenLastCalledWith(true);

    view.update(createFakeOfficeMedia({ room: AURORA, setScreen, self: on }));
    expect(button('Parar de compartilhar')!.getAttribute('aria-pressed')).toBe('true');
    await press('Parar de compartilhar');
    expect(setScreen).toHaveBeenLastCalledWith(false);

    // Parou pela barra do próprio navegador: o botão volta ao normal.
    view.update(createFakeOfficeMedia({ room: AURORA, setScreen }));
    expect(button('Compartilhar tela')!.disabled).toBe(false);
  });

  it('dá para parar mesmo que a sala já tenha mudado', async () => {
    const setScreen = vi.fn(async () => {});
    renderControls(createFakeOfficeMedia({ setScreen, self: on }));
    await press('Parar de compartilhar');
    expect(setScreen).toHaveBeenCalledWith(false);
  });

  it('fechar a janela de escolher a tela não é erro', async () => {
    const setScreen = vi.fn(() => Promise.reject(new MediaError('cancelled', 'Cancelado.')));
    renderControls(createFakeOfficeMedia({ room: AURORA, setScreen }), inAurora());
    await press('Compartilhar tela');
    expect(setScreen).toHaveBeenCalled();
    expect(alert()).toBeNull();
    expect(button('Compartilhar tela')!.getAttribute('aria-busy')).toBe('false');
  });
});

describe('sair da sala', () => {
  const media = createFakeOfficeMedia({ room: AURORA });
  const walking = (path: TilePos[]) => {
    const ana = player('ana', { x: 30, y: 5 });
    return new Map([['ana', { ...ana, move: { ...ana.move, path, startedAt: 1_000 } }]]);
  };

  it.each([
    ['na área aberta', officeSession()],
    ['numa zona aberta', officeSession({ selfZoneId: 'reception' })],
  ])('%s não aparece', (_where, session) => {
    renderControls(createFakeOfficeMedia(), session);
    expect(button('Sair da sala')).toBeNull();
  });

  it('anda até o primeiro tile fora da sala, com ou sem mais gente e com a voz fora do ar', async () => {
    const move = vi.fn<OfficeSession['move']>(async () => player('ana').move);
    const view = renderControls(media, inAurora({ move }));
    await press('Sair da sala');
    expect(move).toHaveBeenLastCalledWith({ x: 23, y: 4 });

    view.update(
      createFakeOfficeMedia({ status: 'unavailable' }),
      officeSession({ selfZoneId: 'meeting-b', move }),
    );
    await press('Sair da sala');
    expect(move).toHaveBeenLastCalledWith({ x: 23, y: 11 });
  });

  it('já a caminho da porta, espera; se a pessoa mudar de rumo, volta a valer', () => {
    const serverNow = () => 1_000;
    const view = renderControls(
      media,
      inAurora({
        serverNow,
        players: walking([
          { x: 24, y: 4 },
          { x: 23, y: 4 },
        ]),
      }),
    );
    expect(button('Sair da sala')!.disabled).toBe(true);
    view.update(media, inAurora({ serverNow, players: walking([{ x: 25, y: 5 }]) }));
    expect(button('Sair da sala')!.disabled).toBe(false);
  });

  it('o servidor recusou: diz por quê', async () => {
    const move = vi.fn<OfficeSession['move']>();
    move.mockRejectedValueOnce(apiErrorFromCode('PATH_NOT_FOUND', 'Path not found'));
    move.mockRejectedValueOnce(apiErrorFromCode('ZONE_LOCKED', 'A sala está trancada.'));
    renderControls(media, inAurora({ move }));
    await press('Sair da sala');
    expect(alert()).toBe('Não há caminho para fora desta sala.');
    await press('Sair da sala');
    expect(alert()).toBe('A sala está trancada.');
  });

  it('sala sem porta: avisa, sem pedir um caminho impossível', async () => {
    const move = vi.fn<OfficeSession['move']>();
    const walls = [...MAP.walls];
    walls[4 * MAP.width + 23] = 'glass';
    const { snapshot } = officeSession();
    const closed = { ...snapshot!, map: { ...MAP, walls } };
    renderControls(media, inAurora({ move, snapshot: closed }));
    await press('Sair da sala');
    expect(move).not.toHaveBeenCalled();
    expect(alert()).toBe('Não há caminho para fora desta sala.');
  });
});
