// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { InvitePreviewDto } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authResponse,
  createFetchRouter,
  errorResponse,
  noContent,
  office,
  unauthorized,
} from '@/lib/testing';

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));

const TOKEN = 'tok-1';
const NEXT = `?next=${encodeURIComponent(`/invites/${TOKEN}`)}`;

const preview = (overrides: Partial<InvitePreviewDto> = {}): InvitePreviewDto => ({
  officeName: 'Time de Produto',
  invitedBy: 'Olga',
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  valid: true,
  ...overrides,
});

let InviteScreen: (typeof import('./invite-screen'))['InviteScreen'];

beforeEach(async () => {
  // A sessão é um módulo com estado: cada teste começa como uma página recém-aberta.
  vi.resetModules();
  ({ InviteScreen } = await import('./invite-screen'));
  nav.replace.mockReset();
  nav.push.mockReset();
});
afterEach(cleanup);

type Routes = Parameters<typeof createFetchRouter>[0];

function open(routes: Routes = {}) {
  const fetchMock = createFetchRouter({
    'POST /auth/refresh': unauthorized,
    [`GET /invites/${TOKEN}`]: () => preview(),
    ...routes,
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<InviteScreen token={TOKEN} />);
  return fetchMock;
}

const signedIn = { 'POST /auth/refresh': () => authResponse() };
const accepts = (fetchMock: ReturnType<typeof open>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/accept'));
const enterButton = () => screen.findByRole('button', { name: 'Entrar no escritório' });

describe('InviteScreen', () => {
  it('sem conta: mostra o convite e leva ao cadastro ou ao login, voltando para cá', async () => {
    const fetchMock = open();
    expect(await screen.findByRole('heading', { name: 'Time de Produto' })).toBeTruthy();
    expect(screen.getByText(/Olga/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Criar conta' }));
    expect(nav.push).toHaveBeenLastCalledWith(`/register${NEXT}`);
    fireEvent.click(screen.getByRole('button', { name: 'Já tenho conta' }));
    expect(nav.push).toHaveBeenLastCalledWith(`/login${NEXT}`);
    expect(screen.queryByRole('button', { name: 'Entrar no escritório' })).toBeNull();
    expect(accepts(fetchMock)).toHaveLength(0);
  });

  it('com sessão no cookie: nunca mostra "Criar conta", diz com qual conta e espera o clique', async () => {
    let answer!: (value: unknown) => void;
    const refresh = new Promise((resolve) => (answer = resolve));
    const fetchMock = open({
      'POST /auth/refresh': () => refresh,
      [`POST /invites/${TOKEN}/accept`]: () => office({ id: 'time' }),
    });
    await screen.findByRole('heading', { name: 'Time de Produto' });
    // A sessão ainda não respondeu: nem uma opção nem outra.
    expect(screen.queryByRole('button')).toBeNull();
    await act(async () => answer(authResponse()));

    const enter = await enterButton();
    expect(screen.getByText('Você vai entrar como Ana.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar conta' })).toBeNull();
    expect(accepts(fetchMock)).toHaveLength(0);

    fireEvent.click(enter);
    fireEvent.click(enter);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/offices/time'));
    expect(accepts(fetchMock)).toHaveLength(1);
  });

  it('"Usar outra conta" sai da sessão e oferece as duas opções', async () => {
    open({ ...signedIn, 'POST /auth/logout': noContent });
    await enterButton();
    fireEvent.click(screen.getByRole('button', { name: 'Usar outra conta' }));
    expect(await screen.findByRole('button', { name: 'Já tenho conta' })).toBeTruthy();
  });

  it('convite vencido diz quando; cancelado ou esgotado diz isso; ninguém tenta entrar', async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    open({
      ...signedIn,
      [`GET /invites/${TOKEN}`]: () => preview({ valid: false, expiresAt: past }),
    });
    expect((await screen.findByText(/venceu em/)).textContent).toContain('Olga');
    expect(screen.queryByRole('button', { name: 'Entrar no escritório' })).toBeNull();
    cleanup();

    open({ [`GET /invites/${TOKEN}`]: () => preview({ valid: false }) });
    expect(await screen.findByText(/cancelado ou já foi usado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar conta' })).toBeNull();
  });

  it('a última vaga acabou depois de abrir a página: mostra o motivo da API', async () => {
    open({
      ...signedIn,
      [`POST /invites/${TOKEN}/accept`]: () =>
        errorResponse(410, 'INVITE_INVALID', 'Este convite já foi usado por todas as pessoas.'),
    });
    fireEvent.click(await enterButton());
    expect(await screen.findByText(/já foi usado por todas as pessoas\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Entrar no escritório' })).toBeNull();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('token desconhecido → "Convite não encontrado"', async () => {
    open({
      [`GET /invites/${TOKEN}`]: () => errorResponse(404, 'NOT_FOUND', 'Convite não encontrado.'),
    });
    expect(await screen.findByRole('heading', { name: 'Convite não encontrado' })).toBeTruthy();
  });

  it('servidor fora do ar: tenta de novo, e quem tem sessão não é tomado por visitante', async () => {
    let up = false;
    open({
      'POST /auth/refresh': () => {
        if (!up) throw new TypeError('Failed to fetch');
        return authResponse();
      },
      [`GET /invites/${TOKEN}`]: () => {
        if (!up) throw new TypeError('Failed to fetch');
        return preview();
      },
    });
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível falar');
    up = true;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { name: 'Time de Produto' })).toBeTruthy();
    expect(screen.getByText('Você vai entrar como Ana.')).toBeTruthy();
  });

  it('nome com marcação aparece como texto', async () => {
    const evil = '<img src=x onerror=alert(1)>';
    open({ [`GET /invites/${TOKEN}`]: () => preview({ officeName: evil, invitedBy: evil }) });
    expect(await screen.findByRole('heading', { name: evil })).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });
});
