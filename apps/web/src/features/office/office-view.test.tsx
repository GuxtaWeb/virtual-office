// @vitest-environment jsdom
import type { GamePlayer, OfficeGame, OfficeGameOptions } from '@vo/game';
import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  createDefaultOfficeMap,
  idleMove,
  randomAvatar,
  type ChatMessageDto,
  type OfficeSnapshot,
  type PlayerState,
  type ServerToClientEvents,
} from '@vo/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import {
  FakeOfficeSessionProvider,
  createFakeOfficeSession,
  createIdleOfficeSession,
  type OfficeSession,
} from '@/features/realtime';

/** Jogo falso que registra as chamadas. */
class FakeGame implements OfficeGame {
  readonly calls: [string, ...unknown[]][] = [];
  readonly players = new Map<string, GamePlayer>();
  constructor(readonly options: OfficeGameOptions) {}
  setMap = (...a: unknown[]) => void this.calls.push(['setMap', ...a]);
  setClockOffset = (...a: unknown[]) => void this.calls.push(['setClockOffset', ...a]);
  upsertPlayer = (p: GamePlayer) => {
    this.players.set(p.userId, p);
    this.calls.push(['upsertPlayer', p.userId]);
  };
  removePlayer = (id: string) => {
    this.players.delete(id);
    this.calls.push(['removePlayer', id]);
  };
  setPlayerMove = (...a: unknown[]) => void this.calls.push(['setPlayerMove', ...a]);
  setPlayerSheet = (...a: unknown[]) => void this.calls.push(['setPlayerSheet', a[0]]);
  setPlayerConnected = (...a: unknown[]) => void this.calls.push(['setPlayerConnected', ...a]);
  showSpeech = (...a: unknown[]) => void this.calls.push(['showSpeech', ...a]);
  setLockedZones = (ids: readonly string[]) => void this.calls.push(['setLockedZones', [...ids]]);
  getPlayerPosition = () => null;
  destroy = () => void this.calls.push(['destroy']);
  named(name: string) {
    return this.calls.filter(([n]) => n === name).map(([, ...args]) => args);
  }
}

const games: FakeGame[] = [];
vi.mock('@vo/game', () => ({
  createOfficeGame: async (options: OfficeGameOptions) => {
    const game = new FakeGame(options);
    games.push(game);
    return game;
  },
}));
const renderAvatarSheet = vi.fn(() => document.createElement('canvas'));
vi.mock('@vo/avatar', () => ({
  renderAvatarSheet: (...args: unknown[]) => renderAvatarSheet(...(args as [])),
}));

const { OfficeView } = await import('./office-view');

const map = createDefaultOfficeMap();
const player = (userId: string, o: Partial<PlayerState> = {}): PlayerState => ({
  userId,
  displayName: userId,
  avatar: DEFAULT_AVATAR,
  role: 'MEMBER',
  move: idleMove(map.spawn, 0),
  connected: true,
  media: MEDIA_OFF,
  ...o,
});
const snapshot: OfficeSnapshot = {
  office: { id: 'office-1', name: 'Escritório Demo' },
  mapVersion: 1,
  map,
  selfUserId: 'ana',
  players: [player('ana'), player('bruno')],
  lockedZoneIds: [],
  serverTime: 0,
};

type Handlers = Partial<Record<keyof ServerToClientEvents, Set<unknown>>>;

function joinedSession(overrides: Partial<OfficeSession> = {}) {
  const handlers: Handlers = {};
  const session = createFakeOfficeSession({
    snapshot,
    selfUserId: 'ana',
    players: new Map(snapshot.players.map((p) => [p.userId, p])),
    serverNow: () => Date.now() + 1_000,
    move: vi.fn(async () => idleMove(map.spawn, 0)),
    on: ((event, handler) => {
      const set = (handlers[event] ??= new Set());
      set.add(handler);
      return () => set.delete(handler);
    }) as OfficeSession['on'],
    ...overrides,
  });
  const emit = <E extends keyof ServerToClientEvents>(
    event: E,
    payload: Parameters<ServerToClientEvents[E]>[0],
  ) => {
    for (const h of handlers[event] ?? []) (h as (p: unknown) => void)(payload);
  };
  return { session, emit };
}

function view(session: OfficeSession) {
  return render(
    <FakeOfficeSessionProvider session={session}>
      <OfficeView />
    </FakeOfficeSessionProvider>,
  );
}

function rerenderWith(r: ReturnType<typeof view>, session: OfficeSession) {
  r.rerender(
    <FakeOfficeSessionProvider session={session}>
      <OfficeView />
    </FakeOfficeSessionProvider>,
  );
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  games.splice(0);
  renderAvatarSheet.mockClear();
});
afterEach(cleanup);

describe('OfficeView: estados da conexão', () => {
  it('conectando e erro mostram a mensagem, sem subir o jogo', async () => {
    const r = view(createIdleOfficeSession());
    expect(screen.getByText('Conectando ao escritório…')).toBeTruthy();
    const error = new ApiError(404, 'NOT_FOUND', 'Escritório não encontrado.');
    rerenderWith(r, createFakeOfficeSession({ status: 'error', error }));
    expect(screen.getByText('Escritório não encontrado.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Voltar aos escritórios' }).getAttribute('href')).toBe(
      '/offices',
    );
    await settle();
    expect(games).toHaveLength(0);
  });

  it('erro depois de entrar (removido, por exemplo): o jogo sai da tela e fica o aviso', async () => {
    const { session } = joinedSession();
    const r = view(session);
    await settle();
    const error = new ApiError(403, 'FORBIDDEN', 'Você não faz mais parte deste escritório.');
    rerenderWith(r, { ...session, status: 'error', error });
    expect(games[0]!.named('destroy')).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toContain(error.message);
    expect(screen.getByRole('link', { name: 'Voltar aos escritórios' })).toBeTruthy();
  });

  it('outra aba: mostra o aviso e não mostra o jogo', async () => {
    const { session } = joinedSession({ status: 'replaced' });
    view(session);
    expect(screen.getByText('Você abriu este escritório em outra aba')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Usar nesta aba' })).toBeTruthy();
    await settle();
    expect(games).toHaveLength(0);
  });

  it('reconectando: o jogo continua e aparece o aviso', async () => {
    const { session } = joinedSession({ status: 'reconnecting' });
    view(session);
    expect(screen.getByText('Reconectando…')).toBeTruthy();
    await settle();
    expect(games).toHaveLength(1);
  });
});

describe('OfficeView: jogo', () => {
  it('sobe o jogo com o mapa, o relógio, os jogadores e as trancas', async () => {
    const { session } = joinedSession({ lockedZoneIds: new Set(['meeting-a']) });
    view(session);
    await settle();
    const game = games[0]!;
    expect(game.options.selfUserId).toBe('ana');
    expect(game.named('setMap')).toEqual([[map]]);
    const [[offset]] = game.named('setClockOffset') as [[number]];
    expect(Math.abs(offset - 1_000)).toBeLessThan(50);
    expect([...game.players.keys()]).toEqual(['ana', 'bruno']);
    expect(game.players.get('ana')?.isSelf).toBe(true);
    expect(game.players.get('bruno')?.isSelf).toBe(false);
    expect(game.named('setLockedZones').at(-1)).toEqual([['meeting-a']]);
    // Uma spritesheet por aparência.
    expect(renderAvatarSheet).toHaveBeenCalledTimes(1);
  });

  it('sincroniza as mudanças: entrada, saída, movimento, presença, nome e avatar', async () => {
    const { session } = joinedSession();
    const r = view(session);
    await settle();
    const game = games[0]!;
    game.calls.splice(0);

    const move = {
      from: map.spawn,
      path: [{ x: 26, y: 20 }],
      startedAt: 5,
      direction: 'NW' as const,
    };
    const avatar = randomAvatar(() => 0.7);
    const players = new Map([
      ['ana', player('ana', { move })],
      ['carla', player('carla')],
    ]);
    rerenderWith(r, { ...session, players });
    await settle();
    expect(game.named('setPlayerMove')).toEqual([['ana', move]]);
    expect(game.named('upsertPlayer')).toEqual([['carla']]);
    expect(game.named('removePlayer')).toEqual([['bruno']]);

    game.calls.splice(0);
    const changed = new Map(players);
    changed.set('carla', player('carla', { connected: false, displayName: 'Carla C', avatar }));
    rerenderWith(r, { ...session, players: changed });
    await settle();
    expect(game.named('setPlayerConnected')).toEqual([['carla', false]]);
    expect(game.named('upsertPlayer')).toEqual([['carla']]); // nome novo
    expect(game.players.get('carla')?.displayName).toBe('Carla C');
    expect(game.named('setPlayerMove')).toEqual([]);
  });

  it('mapa salvo: o jogo recebe o mapa novo antes de mover quem foi recolocado', async () => {
    const { session } = joinedSession();
    const r = view(session);
    await settle();
    const game = games[0]!;
    game.calls.splice(0);
    const edited = { ...map, spawn: { x: 20, y: 22 } };
    const move = idleMove({ x: 26, y: 20 }, 5);
    rerenderWith(r, {
      ...session,
      snapshot: { ...snapshot, mapVersion: 2, map: edited },
      players: new Map([...session.players, ['bruno', player('bruno', { move })]]),
    });
    await settle();
    const relevant = game.calls.filter(([name]) => name === 'setMap' || name === 'setPlayerMove');
    expect(relevant).toEqual([
      ['setMap', edited],
      ['setPlayerMove', 'bruno', move],
    ]);
  });

  it('clique no tile chama move; rota recusada mostra uma dica discreta', async () => {
    const move = vi.fn(async () => {
      throw new ApiError(422, 'PATH_NOT_FOUND', 'Não há caminho até esse lugar.');
    });
    const { session } = joinedSession({ move });
    view(session);
    await settle();
    await act(async () => games[0]!.options.onTileClick?.({ x: 23, y: 1 }));
    expect(move).toHaveBeenCalledWith({ x: 23, y: 1 });
    expect(await screen.findByText('Não dá para chegar aí.')).toBeTruthy();

    move.mockImplementationOnce(async () => {
      throw new ApiError(423, 'ZONE_LOCKED', 'A sala está trancada.');
    });
    await act(async () => games[0]!.options.onTileClick?.({ x: 25, y: 2 }));
    expect(await screen.findByText('A sala está trancada.')).toBeTruthy();
  });

  it('balão de fala para chat:message de OFFICE e ZONE, uma vez por mensagem', async () => {
    const { session, emit } = joinedSession();
    view(session);
    await settle();
    const game = games[0]!;
    const message = (o: Partial<ChatMessageDto>): ChatMessageDto => ({
      id: 'm1',
      officeId: 'office-1',
      channel: 'OFFICE',
      zoneId: null,
      recipientId: null,
      senderId: 'bruno',
      senderName: 'Bruno',
      text: '<b>oi</b>',
      createdAt: new Date().toISOString(),
      ...o,
    });
    act(() => {
      emit('chat:message', message({}));
      emit('chat:message', message({}));
      emit(
        'chat:message',
        message({ id: 'm2', channel: 'ZONE', zoneId: 'reception', text: 'na sala' }),
      );
      emit(
        'chat:message',
        message({ id: 'm3', channel: 'DM', recipientId: 'ana', text: 'segredo' }),
      );
      emit('chat:message', message({ id: 'm4', senderId: 'ninguem', text: 'fantasma' }));
    });
    expect(game.named('showSpeech')).toEqual([
      ['bruno', '<b>oi</b>'],
      ['bruno', 'na sala'],
    ]);
  });

  it('ao desmontar, destrói o jogo', async () => {
    const { session } = joinedSession();
    const r = view(session);
    await settle();
    r.unmount();
    expect(games[0]!.named('destroy')).toHaveLength(1);
  });

  it('o botão da outra aba recarrega a página', () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const { session } = joinedSession({ status: 'replaced' });
    view(session);
    fireEvent.click(screen.getByRole('button', { name: 'Usar nesta aba' }));
    expect(reload).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
