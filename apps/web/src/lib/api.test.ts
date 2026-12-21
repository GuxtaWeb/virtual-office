import type { AuthResponse } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type ApiModule = typeof import('./api');

const API = 'http://localhost:4000/api';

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
  json(401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'Token inválido.' });

function urlOf(call: Parameters<typeof fetch>): string {
  return String(call[0]);
}

function headersOf(call: Parameters<typeof fetch>): Record<string, string> {
  return (call[1]?.headers ?? {}) as Record<string, string>;
}

let mod: ApiModule;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(async () => {
  vi.resetModules();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  mod = await import('./api');
});

describe('api()', () => {
  it('envia JSON com cookies e o token atual', async () => {
    mod.setAccessToken('tok-1');
    fetchMock.mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(mod.api('/me')).resolves.toEqual({ ok: 1 });

    const call = fetchMock.mock.calls[0]!;
    expect(urlOf(call)).toBe(`${API}/me`);
    expect(call[1]).toMatchObject({ method: 'GET', credentials: 'include' });
    expect(headersOf(call)).toMatchObject({
      Accept: 'application/json',
      Authorization: 'Bearer tok-1',
    });
  });

  it('serializa o corpo e usa POST quando há corpo sem método', async () => {
    fetchMock.mockResolvedValueOnce(json(201, { id: 'o1' }));
    await mod.api('/offices', { body: { name: 'Time' } });
    const call = fetchMock.mock.calls[0]!;
    expect(call[1]).toMatchObject({ method: 'POST', body: JSON.stringify({ name: 'Time' }) });
    expect(headersOf(call)['Content-Type']).toBe('application/json');
    expect(headersOf(call).Authorization).toBeUndefined();
  });

  it('401 dispara refresh e repete a chamada uma vez', async () => {
    mod.setAccessToken('old');
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(json(200, authResponse('new')))
      .mockResolvedValueOnce(json(200, { data: 42 }));

    await expect(mod.api('/offices')).resolves.toEqual({ data: 42 });
    expect(fetchMock.mock.calls.map(urlOf)).toEqual([
      `${API}/offices`,
      `${API}/auth/refresh`,
      `${API}/offices`,
    ]);
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(headersOf(fetchMock.mock.calls[2]!).Authorization).toBe('Bearer new');
    expect(mod.getAccessToken()).toBe('new');
  });

  it('duas chamadas 401 simultâneas fazem um refresh só', async () => {
    mod.setAccessToken('old');
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/auth/refresh')) {
        await new Promise((r) => setTimeout(r, 5));
        return json(200, authResponse('new'));
      }
      const auth = (init?.headers as Record<string, string>).Authorization;
      return auth === 'Bearer new' ? json(200, { url: String(input) }) : unauthorized();
    });

    const [a, b] = await Promise.all([mod.api('/a'), mod.api('/b')]);
    expect(a).toEqual({ url: `${API}/a` });
    expect(b).toEqual({ url: `${API}/b` });
    expect(fetchMock.mock.calls.filter((c) => urlOf(c).endsWith('/auth/refresh'))).toHaveLength(1);
  });

  it('refresh que falha rejeita com ApiError 401 e chama onSessionExpired', async () => {
    mod.setAccessToken('old');
    const expired = vi.fn();
    mod.onSessionExpired(expired);
    fetchMock.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized());

    const err = await mod.api('/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(mod.ApiError);
    expect(err).toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(mod.getAccessToken()).toBeNull();
  });

  it('corpo ApiErrorBody vira ApiError com o código, a mensagem e os detalhes', async () => {
    fetchMock.mockResolvedValueOnce(
      json(409, {
        statusCode: 409,
        code: 'EMAIL_TAKEN',
        message: 'Este e-mail já está em uso.',
        details: { field: 'email' },
      }),
    );
    const err = await mod
      .api('/auth/register', { method: 'POST', body: {}, auth: false })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(mod.ApiError);
    expect(err).toBeInstanceOf(Error);
    expect(err).toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'EMAIL_TAKEN',
      message: 'Este e-mail já está em uso.',
      details: { field: 'email' },
    });
  });

  it('com auth: false não manda token nem tenta refresh', async () => {
    mod.setAccessToken('tok');
    const expired = vi.fn();
    mod.onSessionExpired(expired);
    fetchMock.mockResolvedValueOnce(
      json(401, {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha incorretos.',
      }),
    );
    await expect(
      mod.api('/auth/login', { method: 'POST', body: {}, auth: false }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(headersOf(fetchMock.mock.calls[0]!).Authorization).toBeUndefined();
    expect(expired).not.toHaveBeenCalled();
  });

  it('204 resolve com undefined', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(mod.api('/auth/logout', { method: 'POST', auth: false })).resolves.toBeUndefined();
  });

  it('erro sem corpo JSON usa o código do status HTTP', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('<html>404</html>', { status: 404 }))
      .mockResolvedValueOnce(new Response('Too Many', { status: 429 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));
    await expect(mod.api('/x', { auth: false })).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(mod.api('/x', { auth: false })).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
    await expect(mod.api('/x', { auth: false })).rejects.toMatchObject({
      status: 503,
      code: 'INTERNAL',
    });
  });

  it('falha de rede vira ApiError com status 0', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(mod.api('/me')).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'INTERNAL',
    });
  });

  it('cancelamento (AbortError) passa direto, sem virar ApiError', async () => {
    const abort = new DOMException('A operação foi cancelada.', 'AbortError');
    fetchMock.mockRejectedValueOnce(abort);
    await expect(mod.api('/me', { signal: new AbortController().signal })).rejects.toBe(abort);
  });

  it('repetição que volta 401 não entra em laço', async () => {
    mod.setAccessToken('old');
    const expired = vi.fn();
    mod.onSessionExpired(expired);
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(json(200, authResponse('new')))
      .mockResolvedValueOnce(unauthorized());
    await expect(mod.api('/me')).rejects.toMatchObject({ status: 401, code: 'UNAUTHORIZED' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('reaproveita o token que outra chamada já renovou, sem novo refresh', async () => {
    mod.setAccessToken('old');
    fetchMock
      .mockImplementationOnce(async () => {
        // Enquanto esta chamada estava no ar, outra renovou a sessão.
        mod.setAccessToken('new');
        return unauthorized();
      })
      .mockResolvedValueOnce(json(200, { ok: true }));
    await expect(mod.api('/me')).resolves.toEqual({ ok: true });
    expect(fetchMock.mock.calls.map(urlOf)).toEqual([`${API}/me`, `${API}/me`]);
    expect(headersOf(fetchMock.mock.calls[1]!).Authorization).toBe('Bearer new');
  });

  it('refresh sem rede rejeita com status 0 e não derruba a sessão', async () => {
    mod.setAccessToken('old');
    const expired = vi.fn();
    mod.onSessionExpired(expired);
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(mod.api('/me')).rejects.toMatchObject({ status: 0, code: 'INTERNAL' });
    expect(expired).not.toHaveBeenCalled();
    expect(mod.getAccessToken()).toBe('old');
  });
});

describe('refreshSession()', () => {
  it('guarda o token novo e devolve a resposta', async () => {
    fetchMock.mockResolvedValueOnce(json(200, authResponse('fresh')));
    await expect(mod.refreshSession()).resolves.toMatchObject({
      accessToken: 'fresh',
      user: { id: 'u1' },
    });
    expect(mod.getAccessToken()).toBe('fresh');
  });

  it('sem sessão devolve null, limpa o token e não avisa expiração', async () => {
    mod.setAccessToken('old');
    const expired = vi.fn();
    mod.onSessionExpired(expired);
    fetchMock.mockResolvedValueOnce(unauthorized());
    await expect(mod.refreshSession()).resolves.toBeNull();
    expect(mod.getAccessToken()).toBeNull();
    expect(expired).not.toHaveBeenCalled();
  });

  it('chamadas simultâneas fazem uma requisição só (o refresh rotaciona o cookie)', async () => {
    fetchMock.mockResolvedValue(json(200, authResponse('fresh')));
    const [a, b] = await Promise.all([mod.refreshSession(), mod.refreshSession()]);
    expect(a).toBe(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('onSessionExpired()', () => {
  it('devolve uma função que cancela a inscrição', async () => {
    const expired = vi.fn();
    const off = mod.onSessionExpired(expired);
    off();
    fetchMock.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized());
    await expect(mod.api('/me')).rejects.toBeInstanceOf(mod.ApiError);
    expect(expired).not.toHaveBeenCalled();
  });
});

/**
 * LockManager falso e exclusivo: atende um pedido por vez, na ordem de chegada,
 * como o navegador faz entre as abas da mesma origem.
 */
function createFakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  let held = 0;
  const request = vi.fn((name: string, callback: (lock: unknown) => unknown) => {
    const run = tail.then(async () => {
      held++;
      try {
        return await callback({ name, mode: 'exclusive' });
      } finally {
        held--;
      }
    });
    tail = run.catch(() => undefined);
    return run;
  });
  return { request, isHeld: () => held > 0 };
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('lock da sessão entre abas (Web Locks)', () => {
  it('refreshSession() só chama a API com o lock "vo:session" na mão', async () => {
    const locks = createFakeLocks();
    vi.stubGlobal('navigator', { locks });
    let heldDuringFetch = false;
    fetchMock.mockImplementation(async () => {
      heldDuringFetch = locks.isHeld();
      return json(200, authResponse('fresh'));
    });

    await expect(mod.refreshSession()).resolves.toMatchObject({ accessToken: 'fresh' });
    expect(mod.SESSION_LOCK_NAME).toBe('vo:session');
    expect(locks.request).toHaveBeenCalledWith('vo:session', expect.any(Function));
    expect(heldDuringFetch).toBe(true);
    expect(locks.isHeld()).toBe(false);
  });

  it('duas abas renovando juntas: um refresh espera o outro terminar (o cookie gira em ordem)', async () => {
    const locks = createFakeLocks();
    vi.stubGlobal('navigator', { locks });
    const events: string[] = [];
    let n = 0;
    fetchMock.mockImplementation(async () => {
      const id = ++n;
      events.push(`início ${id}`);
      await delay(5);
      events.push(`fim ${id}`);
      return json(200, authResponse(`tok-${id}`));
    });
    const tabA = mod;
    vi.resetModules();
    const tabB: ApiModule = await import('./api');

    const [a, b] = await Promise.all([tabA.refreshSession(), tabB.refreshSession()]);
    expect(events).toEqual(['início 1', 'fim 1', 'início 2', 'fim 2']);
    expect(a?.accessToken).toBe('tok-1');
    expect(b?.accessToken).toBe('tok-2');
    expect(tabA.getAccessToken()).toBe('tok-1');
    expect(tabB.getAccessToken()).toBe('tok-2');
  });

  it('sem navigator.locks, renova direto, como antes', async () => {
    vi.stubGlobal('navigator', {});
    fetchMock.mockResolvedValueOnce(json(200, authResponse('fresh')));
    await expect(mod.refreshSession()).resolves.toMatchObject({ accessToken: 'fresh' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('withSessionLock() espera o refresh em andamento na mesma aba', async () => {
    const locks = createFakeLocks();
    vi.stubGlobal('navigator', { locks });
    const events: string[] = [];
    fetchMock.mockImplementation(async () => {
      events.push('refresh');
      await delay(5);
      return json(200, authResponse('fresh'));
    });
    const refreshing = mod.refreshSession();
    const locked = mod.withSessionLock(async () => {
      events.push('login');
      return 'ok';
    });
    await expect(locked).resolves.toBe('ok');
    await refreshing;
    expect(events).toEqual(['refresh', 'login']);
  });

  it('um refresh recusado não apaga o token que um login trouxe enquanto ele esperava', async () => {
    vi.stubGlobal('navigator', {});
    let answer!: (res: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const pending = mod.refreshSession();
    mod.setAccessToken('do-login');
    answer(unauthorized());
    await expect(pending).resolves.toBeNull();
    expect(mod.getAccessToken()).toBe('do-login');
  });
});

describe('onSessionRefreshed()', () => {
  it('avisa cada refresh bem-sucedido, venha de onde vier', async () => {
    const seen = vi.fn();
    const off = mod.onSessionRefreshed(seen);
    mod.setAccessToken('old');
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(json(200, authResponse('new')))
      .mockResolvedValueOnce(json(200, {}));
    await mod.api('/me');
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0]![0]).toMatchObject({ accessToken: 'new', expiresIn: 900 });

    off();
    fetchMock.mockResolvedValueOnce(json(200, authResponse('newer')));
    await mod.refreshSession();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('não avisa quando não há sessão', async () => {
    const seen = vi.fn();
    mod.onSessionRefreshed(seen);
    fetchMock.mockResolvedValueOnce(unauthorized());
    await mod.refreshSession();
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('logoutSession()', () => {
  it('espera o refresh em andamento, avisa a API com o lock e limpa o token', async () => {
    const locks = createFakeLocks();
    vi.stubGlobal('navigator', { locks });
    mod.setAccessToken('old');
    const events: string[] = [];
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      events.push(url.slice(API.length));
      if (url.endsWith('/auth/refresh')) {
        await delay(5);
        return json(200, authResponse('new'));
      }
      return new Response(null, { status: 204 });
    });

    void mod.refreshSession();
    await mod.logoutSession();
    expect(events).toEqual(['/auth/refresh', '/auth/logout']);
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(headersOf(fetchMock.mock.calls[1]!).Authorization).toBeUndefined();
    expect(locks.request).toHaveBeenCalledTimes(2);
    expect(mod.getAccessToken()).toBeNull();
  });

  it('sem rede, encerra só a sessão local, sem rejeitar', async () => {
    mod.setAccessToken('tok');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(mod.logoutSession()).resolves.toBeUndefined();
    expect(mod.getAccessToken()).toBeNull();
  });
});

describe('apiErrorFromCode()', () => {
  it('usa o status HTTP de cada código', () => {
    expect(mod.apiErrorFromCode('ZONE_LOCKED', 'Sala trancada.')).toMatchObject({
      status: 423,
      code: 'ZONE_LOCKED',
    });
    expect(mod.apiErrorFromCode('PATH_NOT_FOUND', 'Sem caminho.')).toMatchObject({ status: 422 });
    expect(mod.apiErrorFromCode('EMAIL_TAKEN', 'x').status).toBe(409);
  });
});
