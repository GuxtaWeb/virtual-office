// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFetchRouter, errorResponse, jsonResponse, office, sentBody } from '@/lib/testing';

type ScreenModule = typeof import('./offices-screen');

let OfficesScreen: ScreenModule['OfficesScreen'];

beforeEach(async () => {
  vi.resetModules();
  ({ OfficesScreen } = await import('./offices-screen'));
  const { setAccessToken } = await import('@/lib/api');
  setAccessToken('tok-ana');
});

afterEach(cleanup);

function stubApi(routes: Parameters<typeof createFetchRouter>[0]) {
  const fetchMock = createFetchRouter(routes);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const postCalls = (fetchMock: ReturnType<typeof stubApi>) =>
  fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST');

async function openCreateForm() {
  await screen.findByRole('heading', { name: 'Escritório Demo' });
  const toggle = screen.getByRole('button', { name: 'Criar escritório' });
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
}

function typeName(value: string) {
  fireEvent.change(screen.getByLabelText('Nome do escritório'), { target: { value } });
}

const submitCreate = () => fireEvent.click(screen.getByRole('button', { name: 'Criar' }));

describe('OfficesScreen', () => {
  it('lista os escritórios da API com o papel, os membros e o botão Entrar', async () => {
    const fetchMock = stubApi({
      'GET /offices': () => [
        office(),
        office({ id: 'time-produto', name: 'Time de Produto', role: 'MEMBER', memberCount: 1 }),
        office({ id: 'suporte', name: 'Suporte', role: 'ADMIN', memberCount: 12 }),
      ],
    });
    render(<OfficesScreen />);
    expect(screen.getByRole('status').textContent).toBe('Carregando seus escritórios…');

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(3);
    const demo = within(items[0]!);
    expect(demo.getByRole('heading', { name: 'Escritório Demo' })).toBeTruthy();
    expect(demo.getByText('Dono')).toBeTruthy();
    expect(demo.getByText('2 membros')).toBeTruthy();
    const enter = demo.getByRole('link', { name: 'Entrar em Escritório Demo' });
    expect(enter.textContent).toBe('Entrar');
    expect(enter.getAttribute('href')).toBe('/offices/demo-office');
    expect(within(items[1]!).getByText('Membro')).toBeTruthy();
    expect(within(items[1]!).getByText('1 membro')).toBeTruthy();
    expect(within(items[2]!).getByText('Administrador')).toBeTruthy();

    const init = fetchMock.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok-ana');
  });

  it('cada escritório leva às suas pessoas', async () => {
    stubApi({ 'GET /offices': () => [office()] });
    render(<OfficesScreen />);
    const link = await screen.findByRole('link', { name: 'Pessoas de Escritório Demo' });
    expect(link.getAttribute('href')).toBe('/admin/demo-office');
  });

  it('nome com marcação aparece como texto', async () => {
    stubApi({ 'GET /offices': () => [office({ name: '<img src=x onerror=alert(1)>' })] });
    render(<OfficesScreen />);
    const heading = await screen.findByRole('heading', { name: '<img src=x onerror=alert(1)>' });
    expect(heading.querySelector('img')).toBeNull();
  });

  it('mostra o erro em pt-BR e tenta de novo', async () => {
    let fail = true;
    stubApi({
      'GET /offices': () =>
        fail ? errorResponse(500, 'INTERNAL', 'Internal server error') : [office()],
    });
    render(<OfficesScreen />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar seus escritórios.');
    expect(alert.textContent).toContain('O servidor teve um problema. Tente de novo em instantes.');
    expect(alert.textContent).not.toContain('Internal server error');

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'Escritório Demo' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('sem rede, diz que não conseguiu falar com o servidor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    render(<OfficesScreen />);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Não foi possível falar com o servidor. Verifique sua conexão.',
    );
  });

  it('sem escritórios, convida a criar um', async () => {
    stubApi({ 'GET /offices': () => [] });
    render(<OfficesScreen />);
    expect(await screen.findByText('Você ainda não está em nenhum escritório.')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('Criar escritório', () => {
  it('valida o nome em pt-BR antes de chamar a API', async () => {
    const fetchMock = stubApi({ 'GET /offices': () => [office()] });
    render(<OfficesScreen />);
    await openCreateForm();

    submitCreate();
    expect(await screen.findByText('Dê um nome ao escritório.')).toBeTruthy();
    typeName('A');
    submitCreate();
    expect(
      await screen.findByText('O nome do escritório precisa de pelo menos 2 caracteres.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Nome do escritório').getAttribute('aria-invalid')).toBe('true');
    expect(postCalls(fetchMock)).toHaveLength(0);
  });

  it('cria pelo POST /offices e põe o novo escritório no topo da lista', async () => {
    const fetchMock = stubApi({
      'GET /offices': () => [office()],
      'POST /offices': () =>
        jsonResponse(201, office({ id: 'time-produto', name: 'Time de Produto', memberCount: 1 })),
    });
    render(<OfficesScreen />);
    await openCreateForm();
    typeName('  Time de Produto ');
    submitCreate();

    expect(await screen.findByText('Escritório “Time de Produto” criado.')).toBeTruthy();
    expect(sentBody(postCalls(fetchMock)[0]!)).toEqual({ name: 'Time de Produto' });
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole('heading').textContent).toBe('Time de Produto');
    expect(
      within(items[0]!)
        .getByRole('link', { name: 'Entrar em Time de Produto' })
        .getAttribute('href'),
    ).toBe('/offices/time-produto');
    expect(screen.queryByLabelText('Nome do escritório')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Criar escritório' }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('erro da API no nome vai para o campo; os outros, para o alerta do formulário', async () => {
    let respond = () =>
      errorResponse(400, 'VALIDATION_FAILED', 'Dados inválidos.', [
        { code: 'too_small', origin: 'string', minimum: 2, path: ['name'], message: 'Too small' },
      ]);
    stubApi({ 'GET /offices': () => [office()], 'POST /offices': () => respond() });
    render(<OfficesScreen />);
    await openCreateForm();
    typeName('Time');
    submitCreate();
    expect(
      await screen.findByText('O nome do escritório precisa de pelo menos 2 caracteres.'),
    ).toBeTruthy();

    respond = () => errorResponse(429, 'RATE_LIMITED', 'Too many requests');
    submitCreate();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Muitas tentativas. Espere um pouco e tente de novo.',
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('"Cancelar" fecha o formulário sem criar nada', async () => {
    const fetchMock = stubApi({ 'GET /offices': () => [office()] });
    render(<OfficesScreen />);
    await openCreateForm();
    typeName('Rascunho');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByLabelText('Nome do escritório')).toBeNull();
    expect(postCalls(fetchMock)).toHaveLength(0);
  });
});
