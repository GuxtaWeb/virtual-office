// @vitest-environment jsdom
import type { AuthResponse } from '@vo/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const nav = vi.hoisted(() => {
  const router = {
    replace: vi.fn(),
    push: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  };
  return { router, pathname: '/' };
});
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => nav.pathname,
}));

type GateModule = typeof import('./session-gate');
type RequireModule = typeof import('./require-session');
type StoreModule = typeof import('@/lib/session-store');
type ApiModule = typeof import('@/lib/api');

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const auth: AuthResponse = {
  accessToken: 'tok',
  expiresIn: 900,
  user: {
    id: 'demo-ana',
    email: 'ana@demo.local',
    displayName: 'Ana',
    avatar: {
      skin: 'skin-4',
      hair: { style: 'long', color: 'dark-brown' },
      shirt: { style: 'blazer', color: 'teal' },
      pants: { style: 'chinos', color: 'charcoal' },
      shoes: { style: 'loafers', color: 'black' },
      accessory: { style: 'glasses', color: 'black' },
    },
    createdAt: '2026-12-21T15:00:00.000Z',
  },
};
const unauthorized = () =>
  json(401, { statusCode: 401, code: 'UNAUTHORIZED', message: 'Sem sessão.' });

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;
let RequireSession: RequireModule['RequireSession'];
let SessionGate: GateModule['SessionGate'];
let store: StoreModule;
let api: ApiModule;

beforeEach(async () => {
  vi.resetModules();
  nav.router.replace.mockReset();
  nav.pathname = '/offices/demo-office';
  window.history.replaceState(null, '', '/offices/demo-office');
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  ({ RequireSession } = await import('./require-session'));
  ({ SessionGate } = await import('./session-gate'));
  store = await import('@/lib/session-store');
  api = await import('@/lib/api');
});

afterEach(cleanup);

const Secret = () => <p>Conteúdo protegido</p>;

describe('RequireSession', () => {
  it('faz o bootstrap e mostra "carregando" sem renderizar os filhos', async () => {
    fetchMock.mockReturnValueOnce(new Promise<Response>(() => {}));
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    expect(screen.getByRole('status').textContent).toContain('Carregando sua sessão');
    expect(screen.queryByText('Conteúdo protegido')).toBeNull();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/api\/auth\/refresh$/);
  });

  it('com sessão, renderiza os filhos (e o token já está em memória)', async () => {
    fetchMock.mockResolvedValueOnce(json(200, auth));
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    await screen.findByText('Conteúdo protegido');
    expect(api.getAccessToken()).toBe('tok');
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it('sem sessão, manda para /login?next=<rota atual> sem mostrar os filhos', async () => {
    fetchMock.mockResolvedValueOnce(unauthorized());
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    await vi.waitFor(() =>
      expect(nav.router.replace).toHaveBeenCalledWith('/login?next=%2Foffices%2Fdemo-office'),
    );
    expect(screen.queryByText('Conteúdo protegido')).toBeNull();
  });

  it('leva junto a query da rota atual', async () => {
    window.history.replaceState(null, '', '/offices/demo-office?sala=aurora');
    fetchMock.mockResolvedValueOnce(unauthorized());
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    await vi.waitFor(() =>
      expect(nav.router.replace).toHaveBeenCalledWith(
        '/login?next=%2Foffices%2Fdemo-office%3Fsala%3Daurora',
      ),
    );
  });

  it('sessão que expira com a página aberta volta para o login com next', async () => {
    fetchMock.mockResolvedValueOnce(json(200, auth));
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    await screen.findByText('Conteúdo protegido');
    act(() => api.expireSession());
    expect(screen.queryByText('Conteúdo protegido')).toBeNull();
    await vi.waitFor(() =>
      expect(nav.router.replace).toHaveBeenCalledWith('/login?next=%2Foffices%2Fdemo-office'),
    );
  });

  it('depois de "Sair", vai para /login sem next', async () => {
    fetchMock.mockResolvedValueOnce(json(200, auth));
    render(
      <RequireSession>
        <Secret />
      </RequireSession>,
    );
    await screen.findByText('Conteúdo protegido');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await act(() => store.useSession.getState().logout());
    expect(screen.queryByText('Conteúdo protegido')).toBeNull();
    expect(nav.router.replace).toHaveBeenCalledWith('/login');
    expect(nav.router.replace).not.toHaveBeenCalledWith(expect.stringContaining('next='));
  });
});

describe('SessionGate (layout raiz)', () => {
  it('protege /avatar, que não tem RequireSession próprio', async () => {
    nav.pathname = '/avatar';
    window.history.replaceState(null, '', '/avatar');
    fetchMock.mockResolvedValueOnce(unauthorized());
    render(
      <SessionGate>
        <Secret />
      </SessionGate>,
    );
    expect(screen.queryByText('Conteúdo protegido')).toBeNull();
    await vi.waitFor(() =>
      expect(nav.router.replace).toHaveBeenCalledWith('/login?next=%2Favatar'),
    );
  });

  it('protege /offices e libera com sessão', async () => {
    nav.pathname = '/offices';
    fetchMock.mockResolvedValueOnce(json(200, auth));
    render(
      <SessionGate>
        <Secret />
      </SessionGate>,
    );
    await screen.findByText('Conteúdo protegido');
  });

  it('deixa as páginas públicas (/demo, /login, /) em paz, sem chamar a API', () => {
    for (const path of ['/demo', '/login', '/']) {
      nav.pathname = path;
      const { unmount } = render(
        <SessionGate>
          <Secret />
        </SessionGate>,
      );
      expect(screen.getByText('Conteúdo protegido')).toBeTruthy();
      unmount();
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(nav.router.replace).not.toHaveBeenCalled();
  });
});
