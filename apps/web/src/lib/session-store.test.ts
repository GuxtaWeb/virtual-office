import type { AuthResponse } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type ApiModule = typeof import('./api');
type StoreModule = typeof import('./session-store');

const API = 'http://localhost:4000/api';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function authResponse(token: string, displayName = 'Ana', expiresIn = 900): AuthResponse {
  return {
    accessToken: token,
    expiresIn,
    user: {
      id: 'u1',
      email: 'ana@example.com',
      displayName,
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
const noContent = () => new Response(null, { status: 204 });

/** LockManager falso e exclusivo (ver api.test.ts). */
function createFakeLocks() {
  let tail: Promise<unknown> = Promise.resolve();
  const request = vi.fn((name: string, callback: (lock: unknown) => unknown) => {
    const run = tail.then(() => callback({ name, mode: 'exclusive' }));
    tail = run.catch(() => undefined);
    return run;
  });
  return { request };
}

let api: ApiModule;
let store: StoreModule;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

const state = () => store.useSession.getState();

beforeEach(async () => {
  vi.resetModules();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  // Sem Web Locks por padrão (o Node tem `navigator.locks`); os testes do lock põem um falso.
  vi.stubGlobal('navigator', {});
  api = await import('./api');
  store = await import('./session-store');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useSession', () => {
  it('começa carregando', () => {
    expect(state()).toMatchObject({ status: 'loading', user: null, endedBy: null });
  });

  it('bootstrap com sessão válida autentica e guarda o token', async () => {
    fetchMock.mockResolvedValueOnce(json(200, authResponse('tok')));
    await state().bootstrap();
    expect(state()).toMatchObject({
      status: 'authenticated',
      user: { displayName: 'Ana' },
      endedBy: null,
    });
    expect(api.getAccessToken()).toBe('tok');
  });

  it('bootstrap sem sessão fica anônimo', async () => {
    fetchMock.mockResolvedValueOnce(unauthorized());
    await state().bootstrap();
    expect(state()).toMatchObject({ status: 'anonymous', user: null, endedBy: null });
  });

  it('bootstrap sem rede fica anônimo', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state().bootstrap();
    expect(state().status).toBe('anonymous');
  });

  it('bootstrap duplicado (StrictMode) faz um refresh só', async () => {
    fetchMock.mockResolvedValue(json(200, authResponse('tok')));
    const { bootstrap } = state();
    await Promise.all([bootstrap(), bootstrap()]);
    await bootstrap();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bootstrap que termina depois de um login não desfaz o login', async () => {
    let answer!: (res: Response) => void;
    fetchMock
      .mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)))
      .mockResolvedValueOnce(json(200, authResponse('do-login')));
    const booting = state().bootstrap();
    await state().login({ email: 'ana@example.com', password: 'segredo-forte' });
    answer(unauthorized());
    await booting;
    expect(state().status).toBe('authenticated');
    expect(api.getAccessToken()).toBe('do-login');
  });

  it('setAuth autentica e setUser troca o usuário', () => {
    state().setAuth(authResponse('tok'));
    expect(state().status).toBe('authenticated');
    expect(api.getAccessToken()).toBe('tok');
    state().setUser(authResponse('tok', 'Ana Paula').user);
    expect(state().user?.displayName).toBe('Ana Paula');
  });

  it('logout avisa a API pelo cookie e limpa a sessão local', async () => {
    state().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(noContent());
    await state().logout();

    const call = fetchMock.mock.calls[0]!;
    expect(String(call[0])).toBe(`${API}/auth/logout`);
    expect(call[1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(state()).toMatchObject({ status: 'anonymous', user: null, endedBy: 'logout' });
    expect(api.getAccessToken()).toBeNull();
  });

  it('logout sai na hora, antes de a API responder', () => {
    state().setAuth(authResponse('tok'));
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => {}));
    void state().logout();
    expect(state()).toMatchObject({ status: 'anonymous', endedBy: 'logout' });
    expect(api.getAccessToken()).toBeNull();
  });

  it('logout limpa a sessão local mesmo se a API falhar', async () => {
    state().setAuth(authResponse('tok'));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state().logout();
    expect(state().status).toBe('anonymous');
    expect(api.getAccessToken()).toBeNull();
  });

  it('um refresh que termina depois do logout não reabre a sessão', async () => {
    state().setAuth(authResponse('old'));
    let answer!: (res: Response) => void;
    fetchMock
      .mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)))
      .mockResolvedValueOnce(noContent());
    const refreshing = api.refreshSession();
    const loggingOut = state().logout();
    answer(json(200, authResponse('new')));
    await Promise.all([refreshing, loggingOut]);

    expect(state()).toMatchObject({ status: 'anonymous', user: null, endedBy: 'logout' });
    expect(api.getAccessToken()).toBeNull();
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([
      `${API}/auth/refresh`,
      `${API}/auth/logout`,
    ]);
  });

  it('fica anônimo, marcado como expirado, quando a sessão expira numa chamada da API', async () => {
    state().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized());
    await expect(api.api('/me')).rejects.toMatchObject({ status: 401 });
    expect(state()).toMatchObject({ status: 'anonymous', user: null, endedBy: 'expired' });
  });

  it('expiração depois do logout não troca o motivo', async () => {
    state().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(noContent());
    await state().logout();
    api.expireSession();
    expect(state().endedBy).toBe('logout');
  });

  it('refresh por outro caminho (401 numa chamada) atualiza o usuário da sessão', async () => {
    state().setAuth(authResponse('old'));
    fetchMock
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(json(200, authResponse('new', 'Ana Paula')))
      .mockResolvedValueOnce(json(200, {}));
    await api.api('/offices');
    expect(state().user?.displayName).toBe('Ana Paula');
    expect(api.getAccessToken()).toBe('new');
  });
});

describe('login e cadastro', () => {
  it('login: POST /auth/login sem token, com o lock da sessão, e autentica', async () => {
    const locks = createFakeLocks();
    vi.stubGlobal('navigator', { locks });
    api.setAccessToken('velho');
    fetchMock.mockResolvedValueOnce(json(200, authResponse('tok')));

    await state().login({ email: 'ana@example.com', password: 'segredo-forte' });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API}/auth/login`);
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ email: 'ana@example.com', password: 'segredo-forte' }),
    });
    expect((init?.headers as Record<string, string>).Authorization).toBeUndefined();
    expect(locks.request).toHaveBeenCalledWith('vo:session', expect.any(Function));
    expect(state()).toMatchObject({ status: 'authenticated', user: { id: 'u1' }, endedBy: null });
    expect(api.getAccessToken()).toBe('tok');
  });

  it('login recusado rejeita com o ApiError e não autentica', async () => {
    fetchMock.mockResolvedValueOnce(
      json(401, {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'E-mail ou senha incorretos.',
      }),
    );
    await expect(
      state().login({ email: 'ana@example.com', password: 'errada' }),
    ).rejects.toMatchObject({ name: 'ApiError', status: 401, code: 'INVALID_CREDENTIALS' });
    expect(state().status).not.toBe('authenticated');
    expect(api.getAccessToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cadastro: POST /auth/register e autentica com a resposta 201', async () => {
    fetchMock.mockResolvedValueOnce(json(201, authResponse('novo', 'Carla')));
    await state().register({
      email: 'carla@exemplo.com',
      password: 'segredo-forte-1',
      displayName: 'Carla',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${API}/auth/register`);
    expect(init).toMatchObject({ method: 'POST' });
    expect(state()).toMatchObject({ status: 'authenticated', user: { displayName: 'Carla' } });
  });
});

describe('refresh automático', () => {
  const useClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

  it('refreshDelayMs(): 1 min antes de vencer, nunca menos da metade da validade', () => {
    expect(store.REFRESH_MARGIN_MS).toBe(60_000);
    expect(store.refreshDelayMs(900)).toBe(840_000);
    expect(store.refreshDelayMs(60)).toBe(30_000);
    expect(store.refreshDelayMs(Number.NaN)).toBe(840_000);
    expect(store.refreshDelayMs(0)).toBe(840_000);
  });

  it('renova sozinho 1 min antes de o access token vencer, e agenda a próxima', async () => {
    useClock();
    state().setAuth(authResponse('tok'));
    fetchMock.mockImplementation(async () =>
      json(200, authResponse(`tok-${fetchMock.mock.calls.length}`)),
    );

    await vi.advanceTimersByTimeAsync(839_000);
    expect(fetchMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => expect(api.getAccessToken()).toBe('tok-1'));
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${API}/auth/refresh`);
    expect(state().status).toBe('authenticated');

    await vi.advanceTimersByTimeAsync(840_000);
    await vi.waitFor(() => expect(api.getAccessToken()).toBe('tok-2'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renovação recusada encerra a sessão como expirada', async () => {
    useClock();
    const expired = vi.fn();
    api.onSessionExpired(expired);
    state().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(unauthorized());

    await vi.advanceTimersByTimeAsync(840_000);
    await vi.waitFor(() => expect(state().status).toBe('anonymous'));
    expect(state().endedBy).toBe('expired');
    expect(expired).toHaveBeenCalledTimes(1);
    expect(api.getAccessToken()).toBeNull();
  });

  it('sem rede, mantém a sessão e tenta de novo em 15 s', async () => {
    useClock();
    state().setAuth(authResponse('tok'));
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json(200, authResponse('tok-2')));

    await vi.advanceTimersByTimeAsync(840_000);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(state().status).toBe('authenticated');
    expect(api.getAccessToken()).toBe('tok');

    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(api.getAccessToken()).toBe('tok-2'));
  });

  it('logout cancela a renovação agendada', async () => {
    useClock();
    state().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValue(noContent());
    await state().logout();
    await vi.advanceTimersByTimeAsync(2 * 900_000);
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual([`${API}/auth/logout`]);
  });

  it('um refresh fora de hora (401, socket) reagenda a partir do token novo', async () => {
    useClock();
    state().setAuth(authResponse('tok'));
    await vi.advanceTimersByTimeAsync(600_000);
    fetchMock.mockResolvedValueOnce(json(200, authResponse('tok-2')));
    await api.refreshSession();

    // O agendamento antigo (840 s depois do primeiro token) não dispara mais.
    await vi.advanceTimersByTimeAsync(300_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(json(200, authResponse('tok-3')));
    await vi.advanceTimersByTimeAsync(540_000);
    await vi.waitFor(() => expect(api.getAccessToken()).toBe('tok-3'));
  });
});

describe('outras abas do mesmo navegador', () => {
  /** Cada aba carrega os módulos de novo, com a sua memória. O cookie é um só. */
  async function openTab(token: string) {
    vi.resetModules();
    const tab = {
      api: (await import('./api')) as ApiModule,
      store: (await import('./session-store')) as StoreModule,
    };
    tab.store.useSession.getState().setAuth(authResponse(token));
    return tab;
  }

  it('sair numa encerra todas na hora, como quem saiu, e a API é avisada uma vez só', async () => {
    vi.stubGlobal('window', {});
    const [first, second] = [await openTab('tok-1'), await openTab('tok-2')];
    fetchMock.mockResolvedValue(noContent());

    await first.store.useSession.getState().logout();
    await vi.waitFor(() =>
      expect(second.store.useSession.getState()).toMatchObject({
        status: 'anonymous',
        user: null,
        endedBy: 'logout',
      }),
    );
    expect(second.api.getAccessToken()).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uma sessão que venceu numa aba não encerra as outras', async () => {
    vi.stubGlobal('window', {});
    const [first, second] = [await openTab('tok-1'), await openTab('tok-2')];
    first.api.expireSession();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(second.store.useSession.getState().status).toBe('authenticated');
  });

  it('no servidor, onde cada pedido é de uma pessoa, não há canal entre abas', async () => {
    const channel = vi.fn();
    vi.stubGlobal('BroadcastChannel', channel);
    await openTab('tok-1');
    expect(channel).not.toHaveBeenCalled();
  });
});
