// @vitest-environment jsdom
import type { AvatarAppearance } from '@vo/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOfficeMedia, fakeVideoFeed, type OfficeMedia } from '@/features/voice';
import { useIsStageCovered } from '@/features/office/stage-cover';
import { gridLayout } from './grid-layout';
import { AURORA, feeds, Office, officeSession, others, trackedFeed } from './testing';
import { VideoStage } from './video-stage';

vi.mock('@vo/avatar', () => ({
  renderAvatarPreview: (avatar: AvatarAppearance) => {
    const canvas = document.createElement('canvas');
    canvas.dataset.shirt = avatar.shirt.color;
    return canvas;
  },
}));

/** Tamanho que o navegador daria às áreas medidas, e o aviso de que ele mudou. */
const area = { width: 1256, height: 510 };
const resized = new Set<() => void>();

/** O jsdom não tem a API de tela cheia. */
function withFullscreen(enabled: boolean) {
  let current: Element | null = null;
  const change = (next: Element | null) => {
    current = next;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  const request = vi.fn(async function (this: Element) {
    change(this);
  });
  const exit = vi.fn(async () => change(null));
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, value: enabled },
    fullscreenElement: { configurable: true, get: () => current },
    exitFullscreen: { configurable: true, value: exit },
  });
  Object.defineProperty(Element.prototype, 'requestFullscreen', {
    configurable: true,
    value: request,
  });
  return { request, exit, change };
}

beforeEach(() => {
  withFullscreen(true);
  Object.assign(area, { width: 1256, height: 510 });
  resized.clear();
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => area.width);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => area.height);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe() {
        resized.add(this.callback);
      }
      disconnect() {
        resized.delete(this.callback);
      }
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderMeeting(media: Partial<OfficeMedia>) {
  const ui = (next: Partial<OfficeMedia>) => (
    <Office
      session={officeSession({ selfZoneId: 'meeting-a' })}
      media={createFakeOfficeMedia({ room: AURORA, ...next })}
    >
      <VideoStage />
    </Office>
  );
  const view = render(ui(media));
  return { ...view, update: (next: Partial<OfficeMedia>) => view.rerender(ui(next)) };
}

const figure = (name: string) => screen.getByRole('figure', { name });
const names = () => screen.queryAllByRole('figure').map((f) => f.getAttribute('aria-label'));
const button = (name: string | RegExp) => screen.queryByRole('button', { name });
const sharing = (id: string) => ({ screen: fakeVideoFeed(id) });

describe('grade', () => {
  const five = { bruno: {}, carla: {}, davi: {}, elisa: {} };

  it('uma tela por pessoa, a própria primeiro, no tamanho que mais preenche a área', () => {
    renderMeeting({ others: others(five) });
    expect(names()).toEqual([
      'Você, câmera desligada',
      'Bruno, câmera desligada',
      'Carla, câmera desligada',
      'Davi, câmera desligada',
      'Elisa, câmera desligada',
    ]);
    const { tileWidth, tileHeight } = gridLayout(5, area.width, area.height, 12);
    expect(tileWidth).toBeGreaterThan(400);
    for (const tile of screen.getAllByRole('figure')) {
      expect(tile.style.width).toBe(`${tileWidth}px`);
      expect(tile.style.height).toBe(`${tileHeight}px`);
    }
  });

  it('acompanha a janela e o chat, e não deixa observador para trás', () => {
    const view = renderMeeting({ others: others(five) });
    Object.assign(area, { width: 600, height: 420 });
    act(() => resized.forEach((notify) => notify()));
    const { tileWidth } = gridLayout(5, 600, 420, 12);
    expect(figure('Bruno, câmera desligada').style.width).toBe(`${tileWidth}px`);
    view.unmount();
    expect(resized.size).toBe(0);
  });

  it('com câmera, a imagem; sem câmera, o avatar de cada um', () => {
    renderMeeting({ others: others({ bruno: { camera: fakeVideoFeed('cam-bruno') }, carla: {} }) });
    expect(figure('Câmera de Bruno').querySelector('video')?.dataset.feed).toBe('cam-bruno');
    expect(figure('Carla, câmera desligada').querySelector('canvas')?.dataset.shirt).toBe('pink');
    expect(figure('Você, câmera desligada').querySelector('canvas')?.dataset.shirt).toBe('teal');
  });

  it('cobre o mapa, deixando livre o espaço do HUD, da barra e do chat aberto', () => {
    renderMeeting({ others: others({ bruno: {} }) });
    const region = screen.getByRole('region', { name: 'Reunião em Sala Aurora' });
    expect(region.className).toMatch(/\babsolute inset-0\b/);
    expect(region.className).not.toContain('pointer-events-none');
    const content = region.firstElementChild!.className;
    for (const reserved of [
      'top-18',
      'bottom-22',
      'group-has-[[data-chat-panel]]/office:right-86',
    ]) {
      expect(content).toContain(reserved);
    }
  });
});

describe('jogo atrás da reunião', () => {
  function Probe() {
    return <output>{useIsStageCovered() ? 'coberto' : 'à vista'}</output>;
  }

  it('avisa que o mapa está coberto, e que voltou quando a pessoa pede o mapa ou sai da sala', () => {
    render(<Probe />);
    const state = () => screen.getByRole('status').textContent;
    expect(state()).toBe('à vista');
    const view = renderMeeting({ others: others({ bruno: {} }) });
    expect(state()).toBe('coberto');
    fireEvent.click(button('Ver o mapa')!);
    expect(state()).toBe('à vista');
    fireEvent.click(button('Ver a reunião')!);
    expect(state()).toBe('coberto');
    view.unmount();
    expect(state()).toBe('à vista');
  });
});

describe('tela em foco', () => {
  const inFocus = () => button('Tela cheia')?.closest('figure')?.getAttribute('aria-label');

  it('a tela compartilhada ocupa o centro, com as pessoas ao lado, e a imagem não é cortada', () => {
    renderMeeting({ others: others({ bruno: sharing('tela-bruno') }) });
    const video = figure('Tela de Bruno').querySelector('video')!;
    expect(video.dataset.feed).toBe('tela-bruno');
    expect(video.className).toContain('object-contain');
    expect(inFocus()).toBe('Tela de Bruno');
    expect(names()).toEqual(['Tela de Bruno', 'Você, câmera desligada', 'Bruno, câmera desligada']);
  });

  it('a própria tela aparece como "Sua tela", sem espelhar', () => {
    renderMeeting({ self: feeds(sharing('tela-ana')), others: others({ bruno: {} }) });
    expect(figure('Sua tela').querySelector('video')!.className).not.toContain('-scale-x-100');
  });

  it('com mais de uma, a mais recente vai para o foco, e clicar em outra troca', () => {
    const view = renderMeeting({ others: others({ bruno: sharing('tela-bruno'), carla: {} }) });
    const both = { others: others({ bruno: sharing('tela-bruno'), carla: sharing('tela-carla') }) };
    view.update(both);
    expect(inFocus()).toBe('Tela de Carla');

    fireEvent.click(within(figure('Tela de Bruno')).getByRole('button'));
    expect(inFocus()).toBe('Tela de Bruno');
    expect(figure('Tela de Carla').querySelector('video')?.dataset.feed).toBe('tela-carla');
    view.update({ ...both, self: feeds({ mic: true }) });
    expect(inFocus()).toBe('Tela de Bruno');
  });

  it('a mais recente é lembrada mesmo que tenha começado com o mapa à vista', () => {
    const view = renderMeeting({ others: others({ bruno: {}, carla: sharing('tela-carla') }) });
    fireEvent.click(button('Ver o mapa')!);
    view.update({
      others: others({ bruno: sharing('tela-bruno'), carla: sharing('tela-carla') }),
    });
    fireEvent.click(button('Ver a reunião')!);
    expect(inFocus()).toBe('Tela de Bruno');
  });

  it('acabou a transmissão: volta para a grade, sem quadro congelado', () => {
    const feed = trackedFeed('tela-bruno');
    const view = renderMeeting({ others: others({ bruno: { screen: feed } }) });
    expect(feed.elements).toHaveLength(1);
    view.update({ others: others({ bruno: {} }) });
    expect(names()).toEqual(['Você, câmera desligada', 'Bruno, câmera desligada']);
    expect(feed.elements).toEqual([]);
    expect(document.querySelector('video')).toBeNull();
    expect(button('Tela cheia')).toBeNull();
  });

  it('as câmeras não piscam quando a tela entra em foco ou sai: o elemento é o mesmo', () => {
    const camera = fakeVideoFeed('cam-bruno');
    const view = renderMeeting({ others: others({ bruno: { camera } }) });
    const video = figure('Câmera de Bruno').querySelector('video');
    view.update({ others: others({ bruno: { camera, ...sharing('tela') } }) });
    expect(figure('Câmera de Bruno').querySelector('video')).toBe(video);
    view.update({ others: others({ bruno: { camera } }) });
    expect(figure('Câmera de Bruno').querySelector('video')).toBe(video);
  });
});

describe('tela cheia', () => {
  it('abre a tela em foco em tela cheia e fecha pelo botão ou pelo Esc do navegador', async () => {
    const { request, exit, change } = withFullscreen(true);
    renderMeeting({ others: others({ bruno: sharing('tela-bruno') }) });
    await act(async () => fireEvent.click(button('Tela cheia')!));
    expect(request.mock.contexts).toEqual([figure('Tela de Bruno')]);

    await act(async () => fireEvent.click(button('Sair da tela cheia')!));
    expect(exit).toHaveBeenCalledTimes(1);
    expect(button('Tela cheia')).toBeTruthy();

    await act(async () => fireEvent.click(button('Tela cheia')!));
    act(() => change(null));
    expect(button('Tela cheia')).toBeTruthy();
  });

  it('o navegador recusou: nada quebra', async () => {
    const { request } = withFullscreen(true);
    request.mockRejectedValueOnce(new TypeError('Permissions check failed'));
    renderMeeting({ others: others({ bruno: sharing('tela-bruno') }) });
    await act(async () => fireEvent.click(button('Tela cheia')!));
    expect(button('Tela cheia')).toBeTruthy();
  });

  it('onde o navegador não deixa, o botão não aparece', () => {
    withFullscreen(false);
    renderMeeting({ others: others({ bruno: sharing('tela-bruno') }) });
    expect(figure('Tela de Bruno')).toBeTruthy();
    expect(button('Tela cheia')).toBeNull();
  });
});

describe('participantes', () => {
  it('o botão diz quantos são e abre a lista com microfone, câmera e tela de cada um', () => {
    const view = renderMeeting({
      self: feeds({ mic: true }),
      others: others({
        bruno: { mic: true, camera: fakeVideoFeed('cam'), ...sharing('tela') },
        carla: {},
      }),
    });
    const toggle = button('Participantes (3)')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Participantes' })).toBeNull();

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const list = screen.getByRole('list', { name: 'Participantes' });
    expect(toggle.getAttribute('aria-controls')).toBe(list.id);
    const rows = within(list)
      .getAllByRole('listitem')
      .map((row) => [
        row.textContent,
        ...within(row)
          .getAllByRole('img')
          .map((icon) => icon.getAttribute('aria-label')),
      ]);
    expect(rows).toEqual([
      ['Ana (você)', 'Microfone ligado', 'Câmera desligada'],
      ['Bruno', 'Compartilhando a tela', 'Microfone ligado', 'Câmera ligada'],
      ['Carla', 'Microfone desligado', 'Câmera desligada'],
    ]);

    view.update({ others: others({ bruno: {} }) });
    expect(button('Participantes (2)')).toBeTruthy();
    fireEvent.click(button('Participantes (2)')!);
    expect(screen.queryByRole('list', { name: 'Participantes' })).toBeNull();
  });
});
