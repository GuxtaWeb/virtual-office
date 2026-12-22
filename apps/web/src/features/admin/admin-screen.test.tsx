// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { OfficeRole } from '@vo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import {
  ANA,
  authResponse,
  createFetchRouter,
  errorResponse,
  jsonResponse,
  noContent,
  office,
  sentBody,
} from '@/lib/testing';
import { AdminScreen } from './admin-screen';
import { installDialog, invite, member } from './testing';

const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => nav }));
vi.mock('@vo/avatar', () => ({
  renderAvatarPreview: vi.fn(() => document.createElement('canvas')),
}));

const BASE = '/offices/demo-office';
const BRUNO = member({ userId: 'demo-bruno', displayName: 'Bruno', role: 'MEMBER' });
const CARLA = member({ userId: 'demo-carla', displayName: 'Carla', role: 'ADMIN' });
const EVIL = '<img src=x onerror=alert(1)>';

type Routes = Parameters<typeof createFetchRouter>[0];

/** A tela vista pela Ana, com este papel; o dono é a Ana ou a Olga. */
function stub(role: OfficeRole, routes: Routes = {}) {
  const me = member({ role });
  const owner = member({ userId: 'demo-olga', displayName: 'Olga', role: 'OWNER' });
  const members = role === 'OWNER' ? [me, CARLA, BRUNO] : [owner, me, CARLA, BRUNO];
  const fetchMock = createFetchRouter({
    [`GET ${BASE}`]: () => office({ role }),
    [`GET ${BASE}/members`]: () => members,
    [`GET ${BASE}/invites`]: () => [],
    ...routes,
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const calls = (fetchMock: ReturnType<typeof stub>, method: string, path = '') =>
  fetchMock.mock.calls.filter(
    ([url, init]) => (init?.method ?? 'GET') === method && String(url).endsWith(path),
  );

async function open() {
  render(<AdminScreen officeId="demo-office" />);
  await screen.findByRole('heading', { name: 'Pessoas' });
  await screen.findByText('Bruno');
}

const row = (name: string) =>
  within(screen.getAllByRole('listitem').find((item) => within(item).queryByText(name))!);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => within(screen.getByRole('dialog'));

beforeEach(() => {
  installDialog();
  nav.replace.mockReset();
  useSession.getState().setAuth(authResponse(ANA));
});

afterEach(() => {
  cleanup();
  setAccessToken(null);
  vi.useRealTimers();
});

describe('AdminScreen: o que cada papel pode', () => {
  it('OWNER: muda papéis, remove, convida e renomeia, e não sai', async () => {
    stub('OWNER');
    await open();
    expect(screen.getByLabelText<HTMLSelectElement>('Papel de Bruno').value).toBe('MEMBER');
    expect(screen.getByLabelText<HTMLSelectElement>('Papel de Carla').value).toBe('ADMIN');
    expect(screen.queryByLabelText('Papel de Ana')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remover Bruno' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remover Carla' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remover Ana' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sair do escritório' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Criar convite' })).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>('Nome do escritório').value).toBe(
      'Escritório Demo',
    );
  });

  it('ADMIN: remove só membros, convida, renomeia e sai; não muda papéis', async () => {
    stub('ADMIN');
    await open();
    expect(screen.queryByLabelText('Papel de Bruno')).toBeNull();
    expect(row('Carla').getByText('Administrador')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remover Bruno' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remover Carla' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover Olga' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Sair do escritório' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Criar convite' })).toBeTruthy();
    expect(screen.getByLabelText('Nome do escritório')).toBeTruthy();
  });

  it('MEMBER: vê as pessoas e pode sair; nem pede os convites à API', async () => {
    const fetchMock = stub('MEMBER');
    await open();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: /^Remover/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Criar convite' })).toBeNull();
    expect(screen.queryByLabelText('Nome do escritório')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sair do escritório' })).toBeTruthy();
    expect(calls(fetchMock, 'GET', '/invites')).toHaveLength(0);
  });

  it('nomes com marcação aparecem como texto', async () => {
    stub('OWNER', {
      [`GET ${BASE}`]: () => office({ name: EVIL }),
      [`GET ${BASE}/members`]: () => [member(), { ...BRUNO, displayName: EVIL }],
    });
    render(<AdminScreen officeId="demo-office" />);
    expect((await screen.findAllByText(EVIL)).length).toBe(2);
    expect(document.querySelector('img')).toBeNull();
  });

  it('404: explica e leva à lista; erro de rede: tenta de novo', async () => {
    let respond: () => unknown = () => errorResponse(500, 'INTERNAL', 'x');
    stub('OWNER', { [`GET ${BASE}`]: () => respond() });
    render(<AdminScreen officeId="demo-office" />);
    expect((await screen.findByRole('alert')).textContent).toContain('Não foi possível carregar');
    respond = () => errorResponse(404, 'NOT_FOUND', 'Escritório não encontrado.');
    click('Tentar de novo');
    expect(await screen.findByText(/não existe ou você não faz parte dele/)).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Ir para os seus escritórios' }).getAttribute('href'),
    ).toBe('/offices');
  });
});

describe('Membros', () => {
  it('o dono muda o papel de alguém', async () => {
    const fetchMock = stub('OWNER', {
      [`PATCH ${BASE}/members/demo-bruno`]: () => ({ ...BRUNO, role: 'ADMIN' }),
    });
    await open();
    fireEvent.change(screen.getByLabelText('Papel de Bruno'), { target: { value: 'ADMIN' } });
    expect(await screen.findByText('Bruno agora é Administrador.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Papel de Bruno').value).toBe('ADMIN');
    expect(sentBody(calls(fetchMock, 'PATCH')[0]!)).toEqual({ role: 'ADMIN' });
  });

  it('papel recusado (os papéis mudaram): explica, recarrega e tira o que não pode mais', async () => {
    let demoted = false;
    stub('OWNER', {
      [`GET ${BASE}/members`]: () => [
        member({ role: demoted ? 'MEMBER' : 'OWNER' }),
        { ...BRUNO, role: demoted ? 'ADMIN' : 'MEMBER' },
      ],
      [`PATCH ${BASE}/members/demo-bruno`]: () => {
        demoted = true;
        return errorResponse(403, 'FORBIDDEN', 'Você não tem permissão para fazer isso.');
      },
    });
    await open();
    fireEvent.change(screen.getByLabelText('Papel de Bruno'), { target: { value: 'ADMIN' } });
    expect((await screen.findByRole('alert')).textContent).toContain('A lista foi atualizada');
    await waitFor(() => expect(screen.queryByLabelText('Papel de Bruno')).toBeNull());
    expect(row('Bruno').getByText('Administrador')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar convite' })).toBeNull();
  });

  it('remover pede confirmação; Cancelar e Esc não removem e devolvem o foco', async () => {
    const fetchMock = stub('OWNER');
    await open();
    const button = screen.getByRole('button', { name: 'Remover Bruno' });
    for (const cancel of [
      () => fireEvent.click(dialog().getByRole('button', { name: 'Cancelar' })),
      // O navegador traduz o Esc num `<dialog>` modal para o evento `cancel`.
      () => fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true })),
    ]) {
      fireEvent.click(button);
      expect(screen.getByRole('dialog', { name: 'Remover Bruno?' })).toBeTruthy();
      expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true);
      cancel();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(button);
    }
    expect(calls(fetchMock, 'DELETE')).toHaveLength(0);
  });

  it('confirma e a pessoa some da lista, com o foco num lugar que existe', async () => {
    const fetchMock = stub('OWNER', { [`DELETE ${BASE}/members/demo-bruno`]: noContent });
    await open();
    click('Remover Bruno');
    fireEvent.click(dialog().getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('Bruno foi removido do escritório.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(calls(fetchMock, 'DELETE')).toHaveLength(1);
    // O foco volta num efeito, logo depois de o diálogo sair da tela.
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('sem rede, o erro fica no diálogo, para tentar de novo', async () => {
    let online = false;
    stub('OWNER', {
      [`DELETE ${BASE}/members/demo-bruno`]: () => {
        if (!online) throw new TypeError('Failed to fetch');
        return noContent();
      },
    });
    await open();
    click('Remover Bruno');
    fireEvent.click(dialog().getByRole('button', { name: 'Remover' }));
    expect((await dialog().findByRole('alert')).textContent).toContain('Não foi possível falar');
    online = true;
    fireEvent.click(dialog().getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('Bruno foi removido do escritório.')).toBeTruthy();
  });

  it('quem já tinha saído: explica e recarrega a lista', async () => {
    let gone = false;
    stub('ADMIN', {
      [`GET ${BASE}/members`]: () => [member({ role: 'ADMIN' }), ...(gone ? [] : [BRUNO])],
      [`DELETE ${BASE}/members/demo-bruno`]: () => {
        gone = true;
        return errorResponse(404, 'NOT_FOUND', 'Essa pessoa não faz parte do escritório.');
      },
    });
    await open();
    click('Remover Bruno');
    fireEvent.click(dialog().getByRole('button', { name: 'Remover' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Bruno já não faz parte do escritório. A lista foi atualizada.',
    );
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1));
  });

  it('se quem foi removido fui eu, a tela diz isso', async () => {
    let removed = false;
    const notFound = () => errorResponse(404, 'NOT_FOUND', 'Escritório não encontrado.');
    stub('ADMIN', {
      [`GET ${BASE}/members`]: () =>
        removed ? notFound() : [member({ role: 'ADMIN' }), CARLA, BRUNO],
      [`DELETE ${BASE}/members/demo-bruno`]: () => {
        removed = true;
        return notFound();
      },
    });
    await open();
    click('Remover Bruno');
    fireEvent.click(dialog().getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('Você não faz mais parte deste escritório.')).toBeTruthy();
  });

  it('sair pede confirmação e leva à lista de escritórios', async () => {
    const fetchMock = stub('MEMBER', { [`DELETE ${BASE}/members/demo-ana`]: noContent });
    await open();
    click('Sair do escritório');
    expect(screen.getByRole('dialog', { name: 'Sair do escritório?' })).toBeTruthy();
    expect(calls(fetchMock, 'DELETE')).toHaveLength(0);
    fireEvent.click(dialog().getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/offices'));
  });

  it('ao voltar para a janela, a lista mostra quem entrou', async () => {
    let joined = false;
    stub('OWNER', {
      [`GET ${BASE}/members`]: () => [
        member(),
        BRUNO,
        ...(joined ? [member({ userId: 'gil', displayName: 'Gil', role: 'MEMBER' })] : []),
      ],
    });
    await open();
    joined = true;
    fireEvent.focus(window);
    expect(await screen.findByText('Gil')).toBeTruthy();
  });
});

describe('Convites', () => {
  const linkOf = (token: string) => `${window.location.origin}/invites/${token}`;
  const linkField = () => screen.getByLabelText<HTMLInputElement>('Link do convite');

  function stubClipboard(clipboard: unknown) {
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  }
  afterEach(() => stubClipboard(undefined));

  it('cria com os padrões (7 dias, 10 usos) e mostra o link pronto para copiar', async () => {
    const writeText = vi.fn(async () => undefined);
    stubClipboard({ writeText });
    const fetchMock = stub('OWNER', {
      [`POST ${BASE}/invites`]: () => jsonResponse(201, invite({ token: 'novo' })),
    });
    await open();
    await screen.findByText(/Nenhum convite/);
    click('Criar convite');

    await waitFor(() => expect(linkField().value).toBe(linkOf('novo')));
    expect(sentBody(calls(fetchMock, 'POST')[0]!)).toEqual({ expiresInHours: 168, maxUses: 10 });
    expect(document.activeElement).toBe(linkField());
    click('Copiar link');
    expect(await screen.findByText('Link copiado.')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(linkOf('novo'));
  });

  it('manda a validade e o limite escolhidos', async () => {
    const fetchMock = stub('ADMIN', {
      [`POST ${BASE}/invites`]: () => jsonResponse(201, invite()),
    });
    await open();
    const options = (label: string) =>
      [...screen.getByLabelText<HTMLSelectElement>(label).options].map((o) => o.textContent);
    expect(options('Validade')).toEqual(['1 dia', '7 dias', '30 dias']);
    expect(options('Limite de usos')).toEqual(['1 uso', '10 usos', '50 usos', '100 usos']);
    fireEvent.change(screen.getByLabelText('Validade'), { target: { value: '720' } });
    fireEvent.change(screen.getByLabelText('Limite de usos'), { target: { value: '1' } });
    click('Criar convite');
    await waitFor(() => expect(calls(fetchMock, 'POST')).toHaveLength(1));
    expect(sentBody(calls(fetchMock, 'POST')[0]!)).toEqual({ expiresInHours: 720, maxUses: 1 });
  });

  it.each([
    ['sem navigator.clipboard', undefined],
    ['com a cópia recusada', { writeText: () => Promise.reject(new Error('negado')) }],
  ])('%s, deixa o link selecionado e diz como copiar', async (_label, clipboard) => {
    stubClipboard(clipboard);
    stub('OWNER', { [`GET ${BASE}/invites`]: () => [invite()] });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver link' }));
    linkField().setSelectionRange(0, 0);
    click('Copiar link');
    expect(await screen.findByText(/O link está selecionado/)).toBeTruthy();
    expect(document.activeElement).toBe(linkField());
    expect(linkField().selectionStart).toBe(0);
    expect(linkField().selectionEnd).toBe(linkOf('tok-1').length);
  });

  it('a lista mostra usos, prazo e estado; só o ativo tem link e "Revogar"', async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    stub('OWNER', {
      [`GET ${BASE}/invites`]: () => [
        invite({ id: 'a', revoked: true }),
        invite({ id: 'b', expiresAt: past }),
        invite({ id: 'c', uses: 1, maxUses: 1 }),
        invite({ id: 'd', uses: 3 }),
      ],
    });
    await open();
    for (const state of ['Ativo', 'Revogado', 'Vencido', 'Esgotado']) {
      expect(await screen.findByText(state)).toBeTruthy();
    }
    expect(screen.getByText('3 de 10 usos')).toBeTruthy();
    expect(screen.getByText('1 de 1 uso')).toBeTruthy();
    expect(screen.getAllByText(/^Vale até/)).toHaveLength(1);
    expect(screen.getByText(/^Venceu em/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Revogar' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Ver link' })).toHaveLength(1);
  });

  it('revoga sem pedir confirmação e tira o link da tela', async () => {
    const fetchMock = stub('OWNER', {
      [`GET ${BASE}/invites`]: () => [invite()],
      [`DELETE ${BASE}/invites/inv-1`]: noContent,
    });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver link' }));
    click('Revogar');
    expect(await screen.findByText('Revogado')).toBeTruthy();
    expect(screen.queryByLabelText('Link do convite')).toBeNull();
    expect(calls(fetchMock, 'DELETE')).toHaveLength(1);
    // O foco volta num efeito, logo depois de o diálogo sair da tela.
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('administrador rebaixado tenta convidar: explica e a parte de convites some', async () => {
    let demoted = false;
    stub('ADMIN', {
      [`GET ${BASE}/members`]: () => [member({ role: demoted ? 'MEMBER' : 'ADMIN' }), BRUNO],
      [`POST ${BASE}/invites`]: () => {
        demoted = true;
        return errorResponse(403, 'FORBIDDEN', 'Você não tem permissão para fazer isso.');
      },
    });
    await open();
    click('Criar convite');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Criar convite' })).toBeNull());
    expect(screen.getByRole('alert').textContent).toContain('Seu papel mudou');
  });
});

describe('Removido com a página aberta', () => {
  it('criar um convite dá 404: a tela diz que a pessoa não faz mais parte', async () => {
    let removed = false;
    const notFound = () => errorResponse(404, 'NOT_FOUND', 'Escritório não encontrado.');
    stub('ADMIN', {
      [`GET ${BASE}/members`]: () => (removed ? notFound() : [member({ role: 'ADMIN' }), BRUNO]),
      [`POST ${BASE}/invites`]: () => {
        removed = true;
        return notFound();
      },
    });
    await open();
    click('Criar convite');
    expect(await screen.findByText('Você não faz mais parte deste escritório.')).toBeTruthy();
  });
});

describe('Nome do escritório', () => {
  const field = () => screen.getByLabelText<HTMLInputElement>('Nome do escritório');

  it('salva o nome aparado e atualiza o título da página', async () => {
    const fetchMock = stub('OWNER', {
      [`PATCH ${BASE}`]: () => office({ name: 'Casa Nova' }),
    });
    await open();
    fireEvent.change(field(), { target: { value: '  Casa Nova ' } });
    click('Salvar nome');
    expect(await screen.findByText('Nome salvo.')).toBeTruthy();
    expect(sentBody(calls(fetchMock, 'PATCH')[0]!)).toEqual({ name: 'Casa Nova' });
    expect(field().value).toBe('Casa Nova');
    expect(screen.getByText('Casa Nova')).toBeTruthy();
  });

  it('valida antes de chamar a API', async () => {
    const fetchMock = stub('OWNER');
    await open();
    fireEvent.change(field(), { target: { value: 'x' } });
    click('Salvar nome');
    expect(
      await screen.findByText('O nome do escritório precisa de pelo menos 2 caracteres.'),
    ).toBeTruthy();
    expect(calls(fetchMock, 'PATCH')).toHaveLength(0);
  });

  it('o que está sendo digitado não se perde quando a lista recarrega', async () => {
    const fetchMock = stub('OWNER');
    await open();
    fireEvent.change(field(), { target: { value: 'Rascunho' } });
    fireEvent.focus(window);
    await waitFor(() => expect(calls(fetchMock, 'GET', '/members')).toHaveLength(2));
    await act(async () => undefined);
    expect(field().value).toBe('Rascunho');
  });
});
