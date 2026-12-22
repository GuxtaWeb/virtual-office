// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeSession } from '@/features/realtime';
import {
  createFakeOfficeMedia,
  createIdleOfficeMedia,
  fakeVideoFeed,
  type OfficeMedia,
} from '@/features/voice';
import { AURORA, BOREAL, feeds, Office, officeSession, others } from './testing';
import { VideoStage } from './video-stage';

vi.mock('@vo/avatar', () => ({ renderAvatarPreview: () => document.createElement('canvas') }));

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const inAurora = (session: Partial<OfficeSession> = {}) =>
  officeSession({ selfZoneId: 'meeting-a', ...session });

function renderStage(
  media: Partial<OfficeMedia>,
  { session = inAurora(), beside = null }: { session?: OfficeSession; beside?: ReactNode } = {},
) {
  const ui = (next: Partial<OfficeMedia>, nextSession: OfficeSession) => (
    <Office media={createFakeOfficeMedia(next)} session={nextSession}>
      <VideoStage />
      {beside}
    </Office>
  );
  const view = render(ui(media, session));
  return {
    ...view,
    update: (next: Partial<OfficeMedia>, nextSession = session) =>
      view.rerender(ui(next, nextSession)),
  };
}

const meeting = (name = 'Sala Aurora') =>
  screen.queryByRole('region', { name: `Reunião em ${name}` });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const names = () => screen.queryAllByRole('figure').map((f) => f.getAttribute('aria-label'));
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('sala privada: mapa ou reunião', () => {
  it('sozinho, o mapa fica à vista, com a própria bolha e "Ver a reunião"', () => {
    renderStage({ room: AURORA });
    expect(meeting()).toBeNull();
    expect(names()).toEqual(['Você, câmera desligada']);
    expect(screen.getByRole('button', { name: 'Ver a reunião' })).toBeTruthy();
  });

  it('a reunião abre sozinha quando alguém chega, e logo ao entrar se já houver alguém', () => {
    const view = renderStage({ room: AURORA });
    view.update({ room: AURORA, others: others({ bruno: {} }) });
    expect(meeting()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver o mapa' })).toBeTruthy();
    view.unmount();

    renderStage({ room: BOREAL, others: others({ bruno: {} }) });
    expect(meeting('Sala Boreal')).toBeTruthy();
  });

  it('no mapa, todos da sala aparecem em bolhas, com ou sem câmera', () => {
    renderStage({
      room: AURORA,
      others: others({ bruno: {}, carla: { camera: fakeVideoFeed('cam-carla') } }),
    });
    press('Ver o mapa');
    expect(meeting()).toBeNull();
    expect(names()).toEqual([
      'Você, câmera desligada',
      'Bruno, câmera desligada',
      'Câmera de Carla',
    ]);
    const region = screen.getByRole('region', { name: 'Pessoas em Sala Aurora' });
    expect(region.className).toContain('pointer-events-none');
    const button = screen.getByRole('button', { name: 'Ver a reunião' });
    expect(button.closest('[class*="pointer-events-"]')!.className).toContain(
      'pointer-events-auto',
    );
    fireEvent.click(button);
    expect(meeting()).toBeTruthy();
  });

  it('quem escolheu o mapa fica nele até sair da sala, mesmo que chegue mais gente', () => {
    const view = renderStage({ room: AURORA, others: others({ bruno: {} }) });
    press('Ver o mapa');
    view.update({ room: AURORA, others: others({ bruno: {}, carla: {} }) });
    expect(meeting()).toBeNull();

    view.update({ room: { type: 'open' } }, officeSession());
    view.update({ room: AURORA, others: others({ bruno: {} }) });
    expect(meeting()).toBeTruthy();
  });

  it('a escolha é de uma sala só: na outra, a reunião abre sozinha', () => {
    const view = renderStage({ room: AURORA, others: others({ bruno: {} }) });
    press('Ver o mapa');
    view.update({ room: BOREAL, others: others({ carla: {} }) });
    expect(meeting('Sala Boreal')).toBeTruthy();
  });

  it('quem abriu a reunião sozinho continua nela', () => {
    vi.useFakeTimers();
    const view = renderStage({ room: AURORA });
    press('Ver a reunião');
    expect(meeting()).toBeTruthy();
    view.update({ room: AURORA, others: others({ bruno: {} }) });
    view.update({ room: AURORA });
    wait(60_000);
    expect(meeting()).toBeTruthy();
  });

  it('todos saíram: o mapa volta em instantes, mas não se alguém voltar antes', () => {
    vi.useFakeTimers();
    const view = renderStage({ room: AURORA, others: others({ bruno: {} }) });
    view.update({ room: AURORA });
    wait(1_000);
    expect(meeting()).toBeTruthy();
    view.update({ room: AURORA, others: others({ bruno: {} }) });
    wait(60_000);
    expect(meeting()).toBeTruthy();

    view.update({ room: AURORA });
    wait(3_000);
    expect(meeting()).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver a reunião' })).toBeTruthy();
  });

  it('a própria conexão caiu: a reunião espera por ela, e só fecha se não der para voltar', () => {
    vi.useFakeTimers();
    const view = renderStage({ room: AURORA, others: others({ bruno: {} }) });
    for (const status of ['reconnecting', 'connecting'] as const) {
      view.update({ room: AURORA, status });
      wait(60_000);
      expect(meeting()).toBeTruthy();
    }
    view.update({ room: AURORA, status: 'unavailable' });
    wait(3_000);
    expect(meeting()).toBeNull();
  });

  it('saiu da sala: a reunião fecha na hora', () => {
    const view = renderStage({ room: AURORA, others: others({ bruno: {} }) });
    view.update({ room: { type: 'open' }, status: 'connecting' }, officeSession());
    expect(view.container.innerHTML).toBe('');
  });
});

describe('sem conversa, nada cobre o mapa nem os avisos do escritório', () => {
  it('mídia parada', () => {
    const { container } = render(
      <Office media={createIdleOfficeMedia()}>
        <VideoStage />
      </Office>,
    );
    expect(container.innerHTML).toBe('');
  });

  it.each([
    ['antes de entrar no escritório', { snapshot: null, status: 'connecting' as const }],
    ['quando ele abriu em outra aba', { status: 'replaced' as const }],
    ['quando não deu para entrar', { status: 'error' as const }],
  ])('%s', (_when, session) => {
    const media = {
      room: AURORA,
      self: feeds({ camera: fakeVideoFeed('cam-ana') }),
      others: others({ bruno: {} }),
    };
    const view = renderStage(media, { session: inAurora(session) });
    expect(view.container.innerHTML).toBe('');
    view.update({ ...media, room: { type: 'open' } }, officeSession(session));
    expect(view.container.innerHTML).toBe('');
  });
});

describe('teclado', () => {
  const WALK = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'];
  /** O jogo escuta `keydown` no `window`, na subida do evento. */
  const game = vi.fn();
  beforeEach(() => {
    game.mockReset();
    const listener = (event: KeyboardEvent) => game(event.code);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  });
  const received = () => game.mock.calls.map(([code]) => code);
  const company = { room: AURORA, others: others({ bruno: {} }) };

  it('com a reunião à vista, setas e WASD não chegam ao jogo; no mapa, chegam', () => {
    renderStage(company);
    for (const code of WALK) fireEvent.keyDown(document.body, { code });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Ver o mapa' }), { code: 'KeyW' });
    expect(received()).toEqual([]);

    press('Ver o mapa');
    for (const code of WALK) fireEvent.keyDown(document.body, { code });
    expect(received()).toEqual(WALK);
  });

  it('saindo da sala com a reunião aberta, as teclas voltam a andar', () => {
    const view = renderStage(company);
    view.update({ room: { type: 'open' } }, officeSession());
    fireEvent.keyDown(document.body, { code: 'KeyW' });
    expect(received()).toEqual(['KeyW']);
  });

  it('o que é digitado em campos passa', () => {
    renderStage(company, {
      beside: (
        <>
          <input aria-label="campo" />
          <textarea aria-label="área" />
          <div aria-label="editável" contentEditable suppressContentEditableWarning />
        </>
      ),
    });
    // O jsdom não implementa `isContentEditable`.
    const editable = screen.getByLabelText('editável');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    for (const field of [screen.getByLabelText('campo'), screen.getByLabelText('área'), editable]) {
      expect(fireEvent.keyDown(field, { code: 'KeyW' })).toBe(true);
    }
    expect(received()).toEqual(['KeyW', 'KeyW', 'KeyW']);
  });

  it('setas continuam rolando listas e navegando em menus', () => {
    const onKeyDown = vi.fn();
    renderStage(company, {
      beside: (
        <ul role="menu" tabIndex={0} onKeyDown={onKeyDown}>
          <li role="menuitem">Microfone</li>
        </ul>
      ),
    });
    // `true`: ninguém cancelou a ação do navegador (rolar).
    expect(fireEvent.keyDown(screen.getByRole('menu'), { code: 'ArrowDown' })).toBe(true);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(received()).toEqual([]);
  });

  it('as outras teclas e os atalhos com Ctrl passam', () => {
    renderStage(company);
    fireEvent.keyDown(document.body, { code: 'Escape' });
    fireEvent.keyDown(document.body, { code: 'KeyD', ctrlKey: true });
    expect(received()).toEqual(['Escape', 'KeyD']);
  });
});
