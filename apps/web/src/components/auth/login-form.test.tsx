// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authResponse,
  createFetchRouter,
  errorResponse,
  sentBody,
  unauthorized,
} from '@/lib/testing';

const nav = vi.hoisted(() => ({
  router: {
    replace: vi.fn(),
    push: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => nav.router,
  usePathname: () => '/login',
}));

type FormModule = typeof import('./login-form');
type StoreModule = typeof import('@/lib/session-store');

let LoginForm: FormModule['LoginForm'];
let store: StoreModule;

beforeEach(async () => {
  vi.resetModules();
  nav.router.replace.mockReset();
  ({ LoginForm } = await import('./login-form'));
  store = await import('@/lib/session-store');
});

afterEach(cleanup);

function stubApi(routes: Parameters<typeof createFetchRouter>[0]) {
  const fetchMock = createFetchRouter({ 'POST /auth/refresh': unauthorized, ...routes });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const loginCalls = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/auth/login'));

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

describe('LoginForm', () => {
  it('mostra os erros de campo em pt-BR sem chamar a API', async () => {
    const fetchMock = stubApi({});
    render(<LoginForm />);
    submit();

    expect(await screen.findByText('Informe o seu e-mail.')).toBeTruthy();
    expect(screen.getByText('Informe a sua senha.')).toBeTruthy();
    expect(screen.getByLabelText('E-mail').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(screen.getByLabelText('E-mail'));

    fill('E-mail', 'ana@');
    fill('Senha', 'x');
    submit();
    expect(
      await screen.findByText('Informe um e-mail válido, como nome@empresa.com.'),
    ).toBeTruthy();
    expect(screen.queryByText('Informe a sua senha.')).toBeNull();
    expect(loginCalls(fetchMock)).toHaveLength(0);
  });

  it('INVALID_CREDENTIALS aparece em pt-BR e o e-mail continua preenchido', async () => {
    stubApi({
      'POST /auth/login': () =>
        errorResponse(401, 'INVALID_CREDENTIALS', 'Invalid credentials (texto do servidor).'),
    });
    render(<LoginForm />);
    fill('E-mail', 'ana@demo.local');
    fill('Senha', 'senha-errada');
    submit();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('E-mail ou senha incorretos.');
    expect((screen.getByLabelText('E-mail') as HTMLInputElement).value).toBe('ana@demo.local');
    expect(store.useSession.getState().status).not.toBe('authenticated');
    expect(nav.router.replace).not.toHaveBeenCalled();
  });

  it('limite de tentativas e rede fora também aparecem em pt-BR', async () => {
    let attempt = 0;
    stubApi({
      'POST /auth/login': () => {
        attempt++;
        if (attempt === 1) return errorResponse(429, 'RATE_LIMITED', 'Too many requests');
        throw new TypeError('Failed to fetch');
      },
    });
    render(<LoginForm />);
    fill('E-mail', 'ana@demo.local');
    fill('Senha', 'demo12345');
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Muitas tentativas de entrar. Espere um minuto e tente de novo.',
    );

    submit();
    await vi.waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        'Não foi possível falar com o servidor. Verifique sua conexão.',
      ),
    );
  });

  it('entra com os dados normalizados pelo schema e volta para o next interno', async () => {
    const fetchMock = stubApi({ 'POST /auth/login': () => authResponse() });
    render(<LoginForm next="/offices/demo-office" />);
    fill('E-mail', '  Ana@Demo.Local ');
    fill('Senha', 'demo12345');
    submit();

    await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/offices/demo-office'));
    expect(sentBody(loginCalls(fetchMock)[0]!)).toEqual({
      email: 'ana@demo.local',
      password: 'demo12345',
    });
    expect(store.useSession.getState()).toMatchObject({
      status: 'authenticated',
      user: { id: 'demo-ana' },
    });
  });

  it('recusa next externo e vai para /offices', async () => {
    stubApi({ 'POST /auth/login': () => authResponse() });
    render(<LoginForm next="https://evil.example/roubo" />);
    fill('E-mail', 'ana@demo.local');
    fill('Senha', 'demo12345');
    submit();
    await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/offices'));
    expect(nav.router.replace).not.toHaveBeenCalledWith(expect.stringContaining('evil'));
  });

  it('quem já tem sessão vai direto para o destino, sem preencher nada', async () => {
    stubApi({ 'POST /auth/refresh': () => authResponse() });
    render(<LoginForm next="//evil.example" />);
    await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/offices'));
  });
});

describe('LoginForm depois de uma sessão', () => {
  it('avisa quando a sessão expirou (e não chama o refresh de novo)', async () => {
    const fetchMock = stubApi({});
    store.useSession.setState({ status: 'anonymous', user: null, endedBy: 'expired' });
    render(<LoginForm next="/offices/demo-office" />);
    expect(screen.getByRole('status').textContent).toBe(
      'Sua sessão expirou. Entre de novo para continuar.',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('confirma a saída depois de "Sair"', () => {
    stubApi({});
    store.useSession.setState({ status: 'anonymous', user: null, endedBy: 'logout' });
    render(<LoginForm />);
    expect(screen.getByRole('status').textContent).toBe('Você saiu da sua conta.');
  });
});
