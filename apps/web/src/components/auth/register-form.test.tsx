// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANA,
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
  usePathname: () => '/register',
}));

type FormModule = typeof import('./register-form');
type StoreModule = typeof import('@/lib/session-store');

let RegisterForm: FormModule['RegisterForm'];
let store: StoreModule;

beforeEach(async () => {
  vi.resetModules();
  nav.router.replace.mockReset();
  ({ RegisterForm } = await import('./register-form'));
  store = await import('@/lib/session-store');
});

afterEach(cleanup);

function stubApi(routes: Parameters<typeof createFetchRouter>[0]) {
  const fetchMock = createFetchRouter({ 'POST /auth/refresh': unauthorized, ...routes });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const registerCalls = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/auth/register'));

function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillValid() {
  fill('Nome de exibição', 'Carla');
  fill('E-mail', 'carla@exemplo.com');
  fill('Senha', 'segredo-forte-1');
}

const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }));

describe('RegisterForm', () => {
  it('mostra os erros de campo do schema em pt-BR sem chamar a API', async () => {
    const fetchMock = stubApi({});
    render(<RegisterForm />);
    fill('Nome de exibição', 'C');
    fill('E-mail', 'carla@');
    fill('Senha', '1234567');
    submit();

    expect(await screen.findByText('O nome precisa de pelo menos 2 caracteres.')).toBeTruthy();
    expect(screen.getByText('Informe um e-mail válido, como nome@empresa.com.')).toBeTruthy();
    expect(screen.getByText('A senha precisa de pelo menos 8 caracteres.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByLabelText('Nome de exibição'));
    expect(registerCalls(fetchMock)).toHaveLength(0);
  });

  it('EMAIL_TAKEN aparece em pt-BR no campo de e-mail', async () => {
    stubApi({
      'POST /auth/register': () => errorResponse(409, 'EMAIL_TAKEN', 'Email already in use'),
    });
    render(<RegisterForm />);
    fillValid();
    submit();

    expect(await screen.findByText('Este e-mail já está cadastrado.')).toBeTruthy();
    const email = screen.getByLabelText('E-mail');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(email);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(store.useSession.getState().status).not.toBe('authenticated');
  });

  it('erros de campo vindos da API (VALIDATION_FAILED) vão para o campo certo', async () => {
    stubApi({
      'POST /auth/register': () =>
        errorResponse(400, 'VALIDATION_FAILED', 'Dados inválidos.', [
          {
            code: 'too_big',
            origin: 'string',
            maximum: 32,
            path: ['displayName'],
            message: 'Too big: expected string to have <=32 characters',
          },
        ]),
    });
    render(<RegisterForm />);
    fillValid();
    submit();
    expect(await screen.findByText('O nome pode ter no máximo 32 caracteres.')).toBeTruthy();
    expect(screen.getByLabelText('Nome de exibição').getAttribute('aria-invalid')).toBe('true');
  });

  it('cria a conta com os dados normalizados e vai para o next interno', async () => {
    const fetchMock = stubApi({
      'POST /auth/register': () => authResponse({ ...ANA, id: 'u-carla', displayName: 'Carla' }),
    });
    render(<RegisterForm next="/offices/demo-office" />);
    fill('Nome de exibição', '  Carla ');
    fill('E-mail', ' Carla@Exemplo.com ');
    fill('Senha', 'segredo-forte-1');
    submit();

    await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/offices/demo-office'));
    expect(sentBody(registerCalls(fetchMock)[0]!)).toEqual({
      displayName: 'Carla',
      email: 'carla@exemplo.com',
      password: 'segredo-forte-1',
    });
    expect(store.useSession.getState().user?.displayName).toBe('Carla');
  });

  it('sem next, vai para a lista de escritórios (onde está o escritório pessoal)', async () => {
    stubApi({ 'POST /auth/register': () => authResponse() });
    render(<RegisterForm next="javascript:alert(1)" />);
    fillValid();
    submit();
    await vi.waitFor(() => expect(nav.router.replace).toHaveBeenCalledWith('/offices'));
  });
});
