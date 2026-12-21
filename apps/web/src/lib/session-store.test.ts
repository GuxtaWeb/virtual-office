import type { AuthResponse } from '@vo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type ApiModule = typeof import('./api');
type StoreModule = typeof import('./session-store');

const API = 'http://localhost:4000/api';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function authResponse(token: string, displayName = 'Ana'): AuthResponse {
  return {
    accessToken: token,
    expiresIn: 900,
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

let api: ApiModule;
let store: StoreModule;
let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(async () => {
  vi.resetModules();
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  api = await import('./api');
  store = await import('./session-store');
});

describe('useSession', () => {
  it('começa carregando', () => {
    expect(store.useSession.getState()).toMatchObject({ status: 'loading', user: null });
  });

  it('bootstrap com sessão válida autentica e guarda o token', async () => {
    fetchMock.mockResolvedValueOnce(json(200, authResponse('tok')));
    await store.useSession.getState().bootstrap();
    expect(store.useSession.getState()).toMatchObject({
      status: 'authenticated',
      user: { displayName: 'Ana' },
    });
    expect(api.getAccessToken()).toBe('tok');
  });

  it('bootstrap sem sessão fica anônimo', async () => {
    fetchMock.mockResolvedValueOnce(unauthorized());
    await store.useSession.getState().bootstrap();
    expect(store.useSession.getState()).toMatchObject({ status: 'anonymous', user: null });
  });

  it('bootstrap sem rede fica anônimo', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await store.useSession.getState().bootstrap();
    expect(store.useSession.getState().status).toBe('anonymous');
  });

  it('bootstrap duplicado (StrictMode) faz um refresh só', async () => {
    fetchMock.mockResolvedValue(json(200, authResponse('tok')));
    const { bootstrap } = store.useSession.getState();
    await Promise.all([bootstrap(), bootstrap()]);
    await bootstrap();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('setAuth autentica e setUser troca o usuário', () => {
    store.useSession.getState().setAuth(authResponse('tok'));
    expect(store.useSession.getState().status).toBe('authenticated');
    expect(api.getAccessToken()).toBe('tok');
    store.useSession.getState().setUser(authResponse('tok', 'Ana Paula').user);
    expect(store.useSession.getState().user?.displayName).toBe('Ana Paula');
  });

  it('logout avisa a API pelo cookie e limpa a sessão local', async () => {
    store.useSession.getState().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await store.useSession.getState().logout();

    const call = fetchMock.mock.calls[0]!;
    expect(String(call[0])).toBe(`${API}/auth/logout`);
    expect(call[1]).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(store.useSession.getState()).toMatchObject({ status: 'anonymous', user: null });
    expect(api.getAccessToken()).toBeNull();
  });

  it('logout limpa a sessão local mesmo se a API falhar', async () => {
    store.useSession.getState().setAuth(authResponse('tok'));
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await store.useSession.getState().logout();
    expect(store.useSession.getState().status).toBe('anonymous');
    expect(api.getAccessToken()).toBeNull();
  });

  it('fica anônimo quando a sessão expira numa chamada da API', async () => {
    store.useSession.getState().setAuth(authResponse('tok'));
    fetchMock.mockResolvedValueOnce(unauthorized()).mockResolvedValueOnce(unauthorized());
    await expect(api.api('/me')).rejects.toMatchObject({ status: 401 });
    expect(store.useSession.getState()).toMatchObject({ status: 'anonymous', user: null });
  });
});
