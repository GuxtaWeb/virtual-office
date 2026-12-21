import type { AuthResponse } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('socket.io-client', () => ({ io: vi.fn() }));

type ApiModule = typeof import('./api');
type SocketModule = typeof import('./socket');
type Handler = (...args: unknown[]) => void;

/** Socket falso: guarda handlers e deixa o teste disparar eventos. */
function createFakeSocket() {
  const handlers = new Map<string, Handler[]>();
  return {
    connect: vi.fn(),
    emit: vi.fn(),
    on: vi.fn((event: string, handler: Handler) => {
      handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    }),
    trigger(event: string, ...args: unknown[]) {
      for (const h of handlers.get(event) ?? []) h(...args);
    },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function authResponse(token: string): AuthResponse {
  return {
    accessToken: token,
    expiresIn: 900,
    user: {
      id: 'u1',
      email: 'ana@example.com',
      displayName: 'Ana',
      avatar: {
        skin: 'skin-3',
        hair: { style: 'short', color: 'brown' },
        shirt: { style: 'tshirt', color: 'blue' },
        pants: { style: 'jeans', color: 'navy' },
        shoes: { style: 'sneakers', color: 'white' },
        accessory: { style: 'none', color: 'black' },
      },
      createdAt: '2026-12-21T00:00:00.000Z',
    },
  };
}

const unauthorized = () =>
  json(401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'Sem sessão.' });
const flush = () => new Promise((r) => setTimeout(r, 0));

let api: ApiModule;
let mod: SocketModule;
let fake: ReturnType<typeof createFakeSocket>;
let ioMock: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(async () => {
  vi.resetModules();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fake = createFakeSocket();
  const client = await import('socket.io-client');
  ioMock = vi.mocked(client.io) as unknown as ReturnType<typeof vi.fn>;
  ioMock.mockReturnValue(fake);
  api = await import('./api');
  mod = await import('./socket');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('connectOfficeSocket()', () => {
  it('conecta só por websocket e lê o token atual a cada tentativa', () => {
    api.setAccessToken('tok-1');
    const socket = mod.connectOfficeSocket();
    expect(socket).toBe(fake);
    const [url, opts] = ioMock.mock.calls[0]! as [
      string,
      { transports: string[]; auth: (cb: (d: unknown) => void) => void },
    ];
    expect(url).toBe('http://localhost:4000');
    expect(opts.transports).toEqual(['websocket']);

    const seen: unknown[] = [];
    opts.auth((d) => seen.push(d));
    api.setAccessToken('tok-2');
    opts.auth((d) => seen.push(d));
    expect(seen).toEqual([{ token: 'tok-1' }, { token: 'tok-2' }]);
  });

  it('em UNAUTHORIZED renova a sessão e reconecta', async () => {
    api.setAccessToken('old');
    mod.connectOfficeSocket();
    fetchMock.mockResolvedValueOnce(json(200, authResponse('new')));

    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();

    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://localhost:4000/api/auth/refresh');
    expect(fake.connect).toHaveBeenCalledTimes(1);
    expect(api.getAccessToken()).toBe('new');
  });

  it('não renova de novo se o servidor recusa logo depois do refresh (sem laço)', async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    mod.connectOfficeSocket();
    fetchMock.mockImplementation(async () => json(200, authResponse('new')));

    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();
    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fake.connect).toHaveBeenCalledTimes(1);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('volta a poder renovar depois de uma conexão bem-sucedida', async () => {
    mod.connectOfficeSocket();
    fetchMock.mockImplementation(async () => json(200, authResponse('new')));

    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();
    fake.trigger('connect');
    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fake.connect).toHaveBeenCalledTimes(2);
  });

  it('refresh recusado encerra a sessão sem reconectar', async () => {
    const expired = vi.fn();
    api.onSessionExpired(expired);
    mod.connectOfficeSocket();
    fetchMock.mockResolvedValueOnce(unauthorized());

    fake.trigger('connect_error', new Error('UNAUTHORIZED'));
    await flush();

    expect(expired).toHaveBeenCalledTimes(1);
    expect(fake.connect).not.toHaveBeenCalled();
  });

  it('ignora outros erros de conexão (o Socket.IO tenta de novo sozinho)', async () => {
    mod.connectOfficeSocket();
    fake.trigger('connect_error', new Error('websocket error'));
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fake.connect).not.toHaveBeenCalled();
  });
});

describe('emitWithAck()', () => {
  it('resolve com os dados do ack', async () => {
    fake.emit.mockImplementation((_event: string, _payload: unknown, ack: (r: unknown) => void) => {
      ack({
        ok: true,
        data: { move: { from: { x: 1, y: 1 }, path: [], startedAt: 0, direction: 'SE' } },
      });
    });
    const socket = mod.connectOfficeSocket();
    await expect(mod.emitWithAck(socket, 'player:move', { to: { x: 2, y: 3 } })).resolves.toEqual({
      move: { from: { x: 1, y: 1 }, path: [], startedAt: 0, direction: 'SE' },
    });
    expect(fake.emit).toHaveBeenCalledWith(
      'player:move',
      { to: { x: 2, y: 3 } },
      expect.any(Function),
    );
  });

  it('rejeita com ApiError quando o ack vem com erro', async () => {
    fake.emit.mockImplementation((_event: string, _payload: unknown, ack: (r: unknown) => void) => {
      ack({ ok: false, error: { code: 'PATH_NOT_FOUND', message: 'Não há caminho até lá.' } });
    });
    const socket = mod.connectOfficeSocket();
    const err = await mod
      .emitWithAck(socket, 'player:move', { to: { x: 0, y: 0 } })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(api.ApiError);
    expect(err).toMatchObject({
      code: 'PATH_NOT_FOUND',
      status: 422,
      message: 'Não há caminho até lá.',
    });
  });

  it('rejeita quando o servidor não responde a tempo', async () => {
    vi.useFakeTimers();
    const socket = mod.connectOfficeSocket();
    const pending = mod.emitWithAck(socket, 'office:leave', {}, 1000);
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'INTERNAL',
    });
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
  });
});
