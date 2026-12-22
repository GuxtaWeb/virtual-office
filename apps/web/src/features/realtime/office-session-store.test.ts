import {
  DEFAULT_AVATAR,
  MEDIA_OFF,
  createDefaultOfficeMap,
  idleMove,
  randomAvatar,
  type AuthResponse,
  type MoveState,
  type OfficeSnapshot,
  type PlayerState,
} from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { FakeSocket } from './fake-socket';
import {
  JOIN_RETRY_MS,
  LEAVE_TIMEOUT_MS,
  OfficeSessionStore,
  TOKEN_CHECK_MS,
  ZONE_TICK_MS,
  type OfficeSessionDeps,
} from './office-session-store';

const OFFICE = 'office-1';
const map = createDefaultOfficeMap();

function player(userId: string, overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    userId,
    displayName: userId,
    avatar: DEFAULT_AVATAR,
    role: 'MEMBER',
    move: idleMove(map.spawn, 0),
    connected: true,
    media: MEDIA_OFF,
    ...overrides,
  };
}

function snapshot(overrides: Partial<OfficeSnapshot> = {}): OfficeSnapshot {
  return {
    office: { id: OFFICE, name: 'Escritório Demo' },
    mapVersion: 1,
    map,
    selfUserId: 'ana',
    players: [player('ana'), player('bruno')],
    lockedZoneIds: [],
    serverTime: Date.now(),
    ...overrides,
  };
}

function jwt(exp: number): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'ana', exp })}.x`;
}

let socket: FakeSocket;
let deps: OfficeSessionDeps & {
  refreshSession: ReturnType<typeof vi.fn<() => Promise<AuthResponse | null>>>;
  expireSession: ReturnType<typeof vi.fn<() => void>>;
};
let token: string | null;
let store: OfficeSessionStore;

beforeEach(() => {
  vi.useFakeTimers();
  socket = new FakeSocket();
  token = jwt(Math.floor(Date.now() / 1000) + 900);
  deps = {
    connect: () => socket.asSocket(),
    refreshSession: vi.fn(async () => null),
    getAccessToken: () => token,
    expireSession: vi.fn(),
  };
  store = new OfficeSessionStore(OFFICE, deps);
});

afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

/** Conecta e responde o `office:join` com o snapshot. */
async function joined(snap: OfficeSnapshot = snapshot()): Promise<void> {
  store.start();
  socket.serverConnect();
  socket.respond('office:join', { ok: true, data: snap });
  await vi.advanceTimersByTimeAsync(0);
}

const session = () => store.getSession();

describe('OfficeSessionStore: entrar', () => {
  it('conecta, faz office:join e expõe o snapshot', async () => {
    store.start();
    expect(session().status).toBe('connecting');
    expect(session().socket).toBe(socket);
    socket.serverConnect();
    expect(socket.pending('office:join')[0]?.payload).toEqual({ officeId: OFFICE });

    const snap = snapshot({ serverTime: Date.now() + 5_000, lockedZoneIds: ['meeting-a'] });
    socket.respond('office:join', { ok: true, data: snap });
    await vi.advanceTimersByTimeAsync(0);

    const s = session();
    expect(s.status).toBe('joined');
    expect(s.snapshot).toBe(snap);
    expect(s.selfUserId).toBe('ana');
    expect([...s.players.keys()]).toEqual(['ana', 'bruno']);
    expect([...s.lockedZoneIds]).toEqual(['meeting-a']);
    expect(s.selfZoneId).toBe('reception');
    expect(s.serverNow() - Date.now()).toBe(5_000);
  });

  it('avisa quem assina a cada mudança, e a sessão só muda de objeto quando algo muda', async () => {
    const listener = vi.fn();
    store.subscribe(listener);
    const before = session();
    expect(session()).toBe(before);
    await joined();
    expect(listener).toHaveBeenCalled();
    expect(session()).not.toBe(before);
    // Os métodos não mudam de identidade entre versões.
    expect(session().move).toBe(before.move);
    expect(session().on).toBe(before.on);
  });

  it('erro definitivo no join (NOT_FOUND, OFFICE_FULL) → status error, sem tentar de novo', async () => {
    store.start();
    socket.serverConnect();
    socket.respond('office:join', {
      ok: false,
      error: { code: 'NOT_FOUND', message: 'Escritório não encontrado.' },
    });
    await vi.advanceTimersByTimeAsync(JOIN_RETRY_MS * 2);
    expect(session().status).toBe('error');
    expect(session().error).toBeInstanceOf(ApiError);
    expect(session().error?.message).toBe('Escritório não encontrado.');
    expect(socket.pending('office:join')).toHaveLength(0);
  });

  it('erro passageiro no join → tenta de novo depois de um tempo', async () => {
    store.start();
    socket.serverConnect();
    socket.respond('office:join', { ok: false, error: { code: 'INTERNAL', message: 'falhou' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(session().status).toBe('connecting');
    expect(session().error?.code).toBe('INTERNAL');
    expect(socket.pending('office:join')).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(JOIN_RETRY_MS);
    socket.respond('office:join', { ok: true, data: snapshot() });
    await vi.advanceTimersByTimeAsync(0);
    expect(session().status).toBe('joined');
    expect(session().error).toBeNull();
  });
});

describe('OfficeSessionStore: eventos', () => {
  it('aplica player:* e zone:locked como upsert idempotente', async () => {
    await joined();
    const move: MoveState = {
      from: map.spawn,
      path: [{ x: 26, y: 20 }],
      startedAt: 1,
      direction: 'NW',
    };
    const avatar = randomAvatar(() => 0.4);

    socket.serverEmit('player:joined', player('carla'));
    socket.serverEmit('player:moved', { userId: 'bruno', move });
    socket.serverEmit('player:moved', { userId: 'bruno', move });
    socket.serverEmit('player:presence', { userId: 'bruno', connected: false });
    socket.serverEmit('player:updated', {
      userId: 'bruno',
      displayName: 'Bruno B',
      avatar,
      role: 'ADMIN',
    });
    socket.serverEmit('player:media', { userId: 'bruno', mic: true, camera: false, screen: true });
    socket.serverEmit('zone:locked', { zoneId: 'meeting-a', locked: true, byUserId: 'carla' });
    socket.serverEmit('player:left', { userId: 'carla' });
    socket.serverEmit('player:moved', { userId: 'ninguem', move });

    const s = session();
    expect([...s.players.keys()]).toEqual(['ana', 'bruno']);
    expect(s.players.get('bruno')).toEqual(
      player('bruno', {
        move,
        connected: false,
        displayName: 'Bruno B',
        avatar,
        role: 'ADMIN',
        media: { mic: true, camera: false, screen: true },
      }),
    );
    expect([...s.lockedZoneIds]).toEqual(['meeting-a']);
    socket.serverEmit('zone:locked', { zoneId: 'meeting-a', locked: false, byUserId: null });
    expect(session().lockedZoneIds.size).toBe(0);
  });

  it('eventos que chegam antes do ack do join valem por cima do snapshot', async () => {
    store.start();
    socket.serverConnect();
    const move: MoveState = {
      from: map.spawn,
      path: [{ x: 26, y: 20 }],
      startedAt: 1,
      direction: 'NW',
    };
    socket.serverEmit('player:moved', { userId: 'bruno', move });
    socket.serverEmit('player:joined', player('carla'));
    socket.respond('office:join', { ok: true, data: snapshot() });
    await vi.advanceTimersByTimeAsync(0);

    expect(session().players.get('bruno')?.move).toEqual(move);
    expect(session().players.has('carla')).toBe(true);
  });

  it('on() entrega os eventos (inclusive chat:message) até cancelar', async () => {
    await joined();
    const handler = vi.fn();
    const off = session().on('chat:message', handler);
    const message = { id: 'm1', text: 'oi' };
    socket.serverEmit('chat:message', message);
    expect(handler).toHaveBeenCalledWith(message);
    off();
    socket.serverEmit('chat:message', { id: 'm2', text: 'tchau' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('office:map-updated troca o mapa do snapshot', async () => {
    await joined();
    const edited = { ...map, spawn: { x: 2, y: 20 } };
    socket.serverEmit('office:map-updated', { mapVersion: 2, map: edited });
    expect(session().snapshot).toMatchObject({ mapVersion: 2, map: edited });
  });

  it('nunca volta para uma versão antiga do mapa, nem com o que chegou antes do ack', async () => {
    const old = { ...map, spawn: { x: 2, y: 20 } };
    store.start();
    socket.serverConnect();
    socket.serverEmit('office:map-updated', { mapVersion: 2, map: old });
    socket.respond('office:join', { ok: true, data: snapshot({ mapVersion: 3 }) });
    await vi.advanceTimersByTimeAsync(0);
    expect(session().snapshot).toMatchObject({ mapVersion: 3, map });

    const before = session();
    socket.serverEmit('office:map-updated', { mapVersion: 2, map: old });
    socket.serverEmit('office:map-updated', { mapVersion: 3, map: old });
    expect(session()).toBe(before);
  });

  it('sala nova embaixo de quem está parado: selfZoneId muda junto com o mapa', async () => {
    await joined();
    expect(session().selfZoneId).toBe('reception');
    const zones = map.zones.map((z) => (z.id === 'reception' ? { ...z, id: 'sala-nova' } : z));
    socket.serverEmit('office:map-updated', { mapVersion: 2, map: { ...map, zones } });
    expect(session().selfZoneId).toBe('sala-nova');
    socket.serverEmit('office:map-updated', { mapVersion: 3, map: { ...map, zones: [] } });
    expect(session().selfZoneId).toBeNull();
  });
});

describe('OfficeSessionStore: removido do escritório', () => {
  const MESSAGE = 'Você não faz mais parte deste escritório.';

  function expectRemoved(): void {
    const s = session();
    expect(s.status).toBe('error');
    expect(s.error).toBeInstanceOf(ApiError);
    expect(s.error?.message).toBe(MESSAGE);
    // Nada do escritório continua na tela nem alimenta a conversa.
    expect([s.snapshot, s.players.size, s.selfZoneId, s.lockedZoneIds.size]).toEqual([
      null,
      0,
      null,
      0,
    ]);
  }

  it('office:removed → error com o aviso, avisa quem assina e as ações são recusadas', async () => {
    await joined();
    const handler = vi.fn();
    session().on('office:removed', handler);
    socket.serverEmit('office:removed', {});
    expectRemoved();
    expect(handler).toHaveBeenCalledTimes(1);
    await expect(session().move({ x: 1, y: 1 })).rejects.toMatchObject({ code: 'NOT_IN_OFFICE' });
    // Um evento atrasado não traz ninguém de volta.
    socket.serverEmit('player:joined', player('carla'));
    expectRemoved();
  });

  it('não reconecta nem refaz o join, nem quando o socket cai e volta', async () => {
    await joined();
    socket.serverEmit('office:removed', {});
    socket.serverDisconnect('io server disconnect');
    expectRemoved();
    socket.serverConnect();
    await vi.advanceTimersByTimeAsync(JOIN_RETRY_MS * 5);
    expect(socket.connectCalls).toBe(0);
    expect(socket.pending('office:join')).toHaveLength(0);
    expectRemoved();
  });

  it('desliga o socket, para ele não ficar tentando voltar sozinho', async () => {
    await joined();
    socket.serverEmit('office:removed', {});
    expect(socket.connected).toBe(false);
    store.stop();
    expect(socket.pending('office:leave')).toHaveLength(0);
  });

  it.each([
    ['aceito', { ok: true as const, data: snapshot() }],
    ['recusado', { ok: false as const, error: { code: 'INTERNAL' as const, message: 'falhou' } }],
  ])('removido durante o join: o ack %s que chega depois não muda o aviso', async (_, response) => {
    store.start();
    socket.serverConnect();
    socket.serverEmit('office:removed', {});
    socket.respond('office:join', response);
    await vi.advanceTimersByTimeAsync(JOIN_RETRY_MS * 2);
    expectRemoved();
    expect(socket.pending('office:join')).toHaveLength(0);
  });
});

describe('OfficeSessionStore: ações', () => {
  it('move resolve com o MoveState do servidor e o aplica ao próprio avatar', async () => {
    await joined();
    const pending = session().move({ x: 13, y: 20 });
    const sent = socket.pending('player:move')[0];
    expect(sent?.payload).toEqual({ to: { x: 13, y: 20 } });
    const move: MoveState = {
      from: map.spawn,
      path: [{ x: 26, y: 20 }],
      startedAt: 5,
      direction: 'NW',
    };
    socket.respond('player:move', { ok: true, data: { move } });
    await expect(pending).resolves.toEqual(move);
    expect(session().players.get('ana')?.move).toEqual(move);
  });

  it('move recusado rejeita com ApiError e não mexe no avatar', async () => {
    await joined();
    const before = session().players.get('ana');
    const pending = session().move({ x: 23, y: 1 });
    socket.respond('player:move', {
      ok: false,
      error: { code: 'PATH_NOT_FOUND', message: 'Não há caminho até esse lugar.' },
    });
    await expect(pending).rejects.toMatchObject({ code: 'PATH_NOT_FOUND' });
    expect(session().players.get('ana')).toBe(before);
  });

  it('antes do join, as ações rejeitam com NOT_IN_OFFICE', async () => {
    store.start();
    await expect(session().move({ x: 1, y: 1 })).rejects.toMatchObject({ code: 'NOT_IN_OFFICE' });
    await expect(session().setZoneLock('meeting-a', true)).rejects.toBeInstanceOf(ApiError);
  });

  it('setZoneLock e setMediaState aplicam o resultado', async () => {
    await joined();
    const lock = session().setZoneLock('meeting-a', true);
    socket.respond('zone:lock', { ok: true, data: { zoneId: 'meeting-a', locked: true } });
    await expect(lock).resolves.toBeUndefined();
    expect(session().lockedZoneIds.has('meeting-a')).toBe(true);

    const media = { mic: true, camera: true, screen: false };
    const mediaDone = session().setMediaState(media);
    expect(socket.pending('media:state')[0]?.payload).toEqual(media);
    socket.respond('media:state', { ok: true, data: null });
    await mediaDone;
    expect(session().players.get('ana')?.media).toEqual(media);
  });

  it('selfZoneId acompanha o próprio avatar a cada tile', async () => {
    const T = Date.now();
    const entering: MoveState = {
      from: { x: 22, y: 4 },
      path: [
        { x: 23, y: 4 },
        { x: 24, y: 4 },
      ],
      startedAt: T,
      direction: 'SE',
    };
    await joined(snapshot({ players: [player('ana', { move: entering })], serverTime: T }));
    expect(session().selfZoneId).toBe('workspace');
    await vi.advanceTimersByTimeAsync(250);
    expect(session().selfZoneId).toBeNull(); // na porta
    await vi.advanceTimersByTimeAsync(250 + ZONE_TICK_MS);
    expect(session().selfZoneId).toBe('meeting-a');
  });
});

describe('OfficeSessionStore: queda, reconexão e outra aba', () => {
  it('queda de rede → reconnecting; ao voltar, refaz o join com snapshot novo, sem duplicar', async () => {
    await joined();
    socket.serverDisconnect('transport close');
    expect(session().status).toBe('reconnecting');
    expect(socket.connectCalls).toBe(0); // o Socket.IO reconecta sozinho

    socket.serverConnect();
    expect(socket.pending('office:join')).toHaveLength(1);
    socket.respond('office:join', {
      ok: true,
      data: snapshot({ players: [player('ana'), player('carla')], serverTime: Date.now() - 2_000 }),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(session().status).toBe('joined');
    expect([...session().players.keys()]).toEqual(['ana', 'carla']);
    expect(Math.round((session().serverNow() - Date.now()) / 100)).toBe(-20);
  });

  it('desligado pelo servidor sem ser outra aba → pede a reconexão', async () => {
    await joined();
    socket.serverDisconnect('io server disconnect');
    expect(session().status).toBe('reconnecting');
    expect(socket.connectCalls).toBe(1);
  });

  it('session:replaced → status replaced, sem reconectar', async () => {
    await joined();
    socket.serverEmit('session:replaced', {});
    socket.serverDisconnect('io server disconnect');
    expect(session().status).toBe('replaced');
    expect(socket.connectCalls).toBe(0);
    socket.serverConnect();
    expect(socket.pending('office:join')).toHaveLength(0);
  });
});

describe('OfficeSessionStore: sair da página', () => {
  it('stop para de atualizar, avisa com office:leave e só desliga depois da resposta', async () => {
    await joined();
    const listener = vi.fn();
    store.subscribe(listener);
    store.stop();
    socket.serverEmit('player:left', { userId: 'bruno' });
    expect(listener).not.toHaveBeenCalled();
    expect(socket.pending('office:leave').map((sent) => sent.payload)).toEqual([{}]);
    // Desligar antes perderia o aviso: o Socket.IO ignora o que chega junto com a desconexão.
    expect(socket.connected).toBe(true);

    socket.respond('office:leave', { ok: true, data: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(socket.connected).toBe(false);
  });

  it('desliga mesmo se o servidor não responder ao office:leave', async () => {
    await joined();
    store.stop();
    await vi.advanceTimersByTimeAsync(LEAVE_TIMEOUT_MS);
    expect(socket.connected).toBe(false);
  });

  it('sem conexão não há a quem avisar: só desliga, para não reconectar', () => {
    store.start();
    store.stop();
    expect(socket.pending('office:leave')).toHaveLength(0);
    expect(socket.disconnectCalls).toBe(1);
  });

  it('com o escritório já em outra aba, sai sem tirar a outra aba de lá', async () => {
    await joined();
    socket.serverEmit('session:replaced', {});
    store.stop();
    expect(socket.pending('office:leave')).toHaveLength(0);
    expect(socket.connected).toBe(false);
  });
});

describe('OfficeSessionStore: renovação do token', () => {
  it('renova cerca de 1 min antes de vencer', async () => {
    token = jwt(Math.floor(Date.now() / 1000) + 120);
    deps.refreshSession.mockImplementation(async () => {
      token = jwt(Math.floor(Date.now() / 1000) + 900);
      return { accessToken: token, expiresIn: 900 } as AuthResponse;
    });
    await joined();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(deps.refreshSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TOKEN_CHECK_MS + 1_000);
    expect(deps.refreshSession).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(TOKEN_CHECK_MS * 5);
    expect(deps.refreshSession).toHaveBeenCalledTimes(1);
    expect(deps.expireSession).not.toHaveBeenCalled();
  });

  it('se a renovação diz que a sessão acabou, expira a sessão', async () => {
    token = jwt(Math.floor(Date.now() / 1000) + 30);
    await joined();
    await vi.advanceTimersByTimeAsync(TOKEN_CHECK_MS);
    expect(deps.refreshSession).toHaveBeenCalled();
    expect(deps.expireSession).toHaveBeenCalled();
  });
});
