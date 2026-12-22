// @vitest-environment jsdom
import { renderAvatarPreview } from '@vo/avatar';
import {
  AVATAR_STYLES,
  CLOTH_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  avatarAppearanceSchema,
  type AvatarAppearance,
  type UserDto,
} from '@vo/shared';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { AvatarEditor } from './avatar-editor';

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: vi.fn(),
}));
vi.mock('@vo/avatar', () => ({
  renderAvatarPreview: vi.fn(() => document.createElement('canvas')),
}));

const apiMock = vi.mocked(api);
const previewMock = vi.mocked(renderAvatarPreview);

const AVATAR: AvatarAppearance = {
  skin: 'skin-6',
  hair: { style: 'long', color: 'black' },
  shirt: { style: 'hoodie', color: 'teal' },
  pants: { style: 'joggers', color: 'charcoal' },
  shoes: { style: 'boots', color: 'red' },
  accessory: { style: 'glasses', color: 'black' },
};

const USER: UserDto = {
  id: 'u1',
  email: 'ana@exemplo.com',
  displayName: 'Ana',
  avatar: AVATAR,
  createdAt: '2026-12-21T00:00:00.000Z',
};

/** `GET /me` devolve o usuário; `PUT /me/avatar` devolve-o com o corpo enviado. */
function serveApi() {
  apiMock.mockImplementation(async (path, opts) =>
    path === '/me' ? USER : { ...USER, avatar: opts?.body as AvatarAppearance },
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const tab = (name: string) => screen.getByRole('tab', { name });
const preview = () => screen.getByRole('img', { name: /pré-visualização/i });
const group = (name: string) => within(screen.getByRole('group', { name }));
const pressed = (name: string) =>
  group(name)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.getAttribute('aria-label'));

const putCalls = () => apiMock.mock.calls.filter(([path]) => path === '/me/avatar');

async function renderReady() {
  render(<AvatarEditor />);
  await screen.findByRole('tablist');
}

beforeEach(() => {
  apiMock.mockReset();
  previewMock.mockClear();
  serveApi();
  useSession.setState({ status: 'authenticated', user: USER });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AvatarEditor — carregamento', () => {
  it('busca a aparência atual em GET /me e a mostra selecionada', async () => {
    render(<AvatarEditor />);
    expect(screen.getByText(/carregando seu avatar/i)).toBeTruthy();
    await screen.findByRole('tablist');

    expect(apiMock.mock.calls[0]![0]).toBe('/me');
    expect(pressed('Tom de pele')).toEqual(['Tom 6']);
    fireEvent.click(tab('Cabelo'));
    expect(pressed('Penteado')).toEqual(['Longo']);
    expect(pressed('Cor do cabelo')).toEqual(['Preto']);
  });

  it('sem sessão, explica e oferece o link para entrar (sem redirecionar)', async () => {
    apiMock.mockRejectedValue(new ApiError(401, 'UNAUTHORIZED', 'Sua sessão expirou.'));
    render(<AvatarEditor />);

    expect((await screen.findByRole('alert')).textContent).toMatch(/precisa entrar/i);
    expect(screen.getByRole('link', { name: 'Entrar' }).getAttribute('href')).toContain('/login');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('em falha do servidor, mostra a mensagem e permite tentar de novo', async () => {
    apiMock.mockRejectedValueOnce(new ApiError(0, 'INTERNAL', 'Servidor fora do ar.'));
    render(<AvatarEditor />);
    expect((await screen.findByRole('alert')).textContent).toContain('Servidor fora do ar.');

    fireEvent.click(button('Tentar de novo'));
    expect(await screen.findByRole('tablist')).toBeTruthy();
  });
});

describe('AvatarEditor — abas, peças e paleta', () => {
  it('tem as seis abas e cada uma mostra as peças e a paleta da camada', async () => {
    await renderReady();
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Corpo',
      'Cabelo',
      'Camisa',
      'Calça',
      'Sapatos',
      'Acessórios',
    ]);
    expect(group('Tom de pele').getAllByRole('button')).toHaveLength(
      Object.keys(SKIN_TONES).length,
    );

    const layers = [
      ['Cabelo', 'Penteado', AVATAR_STYLES.hair, 'Cor do cabelo', HAIR_COLORS],
      ['Camisa', 'Modelo de camisa', AVATAR_STYLES.shirt, 'Cor da camisa', CLOTH_COLORS],
      ['Calça', 'Modelo de calça', AVATAR_STYLES.pants, 'Cor da calça', CLOTH_COLORS],
      ['Sapatos', 'Modelo de sapato', AVATAR_STYLES.shoes, 'Cor dos sapatos', CLOTH_COLORS],
      ['Acessórios', 'Acessório', AVATAR_STYLES.accessory, 'Cor do acessório', CLOTH_COLORS],
    ] as const;
    for (const [name, styles, styleIds, colors, palette] of layers) {
      fireEvent.click(tab(name));
      expect(tab(name).getAttribute('aria-selected')).toBe('true');
      expect(group(styles).getAllByRole('button'), name).toHaveLength(styleIds.length);
      expect(group(colors).getAllByRole('button'), name).toHaveLength(Object.keys(palette).length);
    }
  });

  it('as setas do teclado trocam de aba', async () => {
    await renderReady();
    fireEvent.keyDown(tab('Corpo'), { key: 'ArrowRight' });
    expect(tab('Cabelo').getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tab('Cabelo'));
    fireEvent.keyDown(tab('Cabelo'), { key: 'ArrowLeft' });
    fireEvent.keyDown(tab('Corpo'), { key: 'ArrowLeft' });
    expect(tab('Acessórios').getAttribute('aria-selected')).toBe('true');
  });
});

describe('AvatarEditor — preview', () => {
  it('gira nas 4 direções com ⟲ e ⟳', async () => {
    await renderReady();
    const direction = () => preview().getAttribute('data-direction');
    const turn = (name: string) => {
      fireEvent.click(button(name));
      return direction();
    };

    expect(direction()).toBe('SE');
    expect([1, 2, 3, 4].map(() => turn('Girar para a direita'))).toEqual(['SW', 'NW', 'NE', 'SE']);
    expect(turn('Girar para a esquerda')).toBe('NE');
  });

  it('anima a caminhada (frames 1 a 4) e para no frame 0', async () => {
    await renderReady();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Andando' }));
    expect(preview().getAttribute('data-frame')).toBe('0');

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Andando' }));
    const seen = [preview().getAttribute('data-frame')];
    for (let i = 0; i < 4; i++) {
      act(() => void vi.advanceTimersByTime(150));
      seen.push(preview().getAttribute('data-frame'));
    }
    expect(seen).toEqual(['1', '2', '3', '4', '1']);
    expect(previewMock).toHaveBeenCalledWith(AVATAR, 'SE', 3);
  });
});

describe('AvatarEditor — salvar e aleatório', () => {
  it('salva as escolhas com PUT /me/avatar e atualiza a sessão', async () => {
    await renderReady();
    fireEvent.click(button('Tom 2'));
    fireEvent.click(tab('Cabelo'));
    fireEvent.click(button('Coque'));
    fireEvent.click(button('Ruivo'));
    fireEvent.click(tab('Camisa'));
    fireEvent.click(button('Blazer'));
    fireEvent.click(button('Vinho'));
    fireEvent.click(tab('Acessórios'));
    fireEvent.click(button('Boné'));
    fireEvent.click(button('Salvar'));

    expect(await screen.findByText('Avatar salvo!')).toBeTruthy();
    const [[, opts]] = putCalls() as [Parameters<typeof api>];
    expect(opts?.method).toBe('PUT');
    expect(avatarAppearanceSchema.parse(opts?.body)).toEqual({
      ...AVATAR,
      skin: 'skin-2',
      hair: { style: 'bun', color: 'ginger' },
      shirt: { style: 'blazer', color: 'burgundy' },
      accessory: { style: 'cap', color: 'black' },
    });
    expect(useSession.getState().user?.avatar).toEqual(opts?.body);
  });

  it('"Aleatório" sorteia uma aparência válida, que pode ser salva', async () => {
    await renderReady();
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    fireEvent.click(button('Aleatório'));
    fireEvent.click(button('Salvar'));

    await screen.findByText('Avatar salvo!');
    const body = putCalls()[0]![1]!.body;
    expect(avatarAppearanceSchema.safeParse(body).success).toBe(true);
    expect(body).not.toEqual(AVATAR);
  });

  it('não deixa salvar duas vezes enquanto a primeira está no ar', async () => {
    await renderReady();
    let finish!: (user: UserDto) => void;
    apiMock.mockReturnValueOnce(new Promise<UserDto>((resolve) => (finish = resolve)));
    fireEvent.click(button('Salvar'));
    fireEvent.click(button('Salvando…'));
    expect(putCalls()).toHaveLength(1);
    await act(async () => finish(USER));
    expect(screen.getByText('Avatar salvo!')).toBeTruthy();
  });

  it('mudar o avatar durante o envio não anuncia como salva a mudança que ficou de fora', async () => {
    await renderReady();
    let finish!: (user: UserDto) => void;
    apiMock.mockReturnValueOnce(new Promise<UserDto>((resolve) => (finish = resolve)));
    fireEvent.click(button('Salvar'));
    fireEvent.click(button('Tom 2'));
    await act(async () => finish(USER));
    expect(screen.queryByText('Avatar salvo!')).toBeNull();
    expect(pressed('Tom de pele')).toEqual(['Tom 2']);

    fireEvent.click(button('Salvar'));
    expect(await screen.findByText('Avatar salvo!')).toBeTruthy();
    expect(putCalls()[1]![1]!.body).toEqual({ ...AVATAR, skin: 'skin-2' });
  });

  it('mostra o erro da API ao salvar e mantém as escolhas', async () => {
    await renderReady();
    fireEvent.click(button('Tom 1'));
    apiMock.mockRejectedValueOnce(new ApiError(400, 'VALIDATION_FAILED', 'Dados inválidos.'));
    fireEvent.click(button('Salvar'));

    expect((await screen.findByRole('alert')).textContent).toContain('Dados inválidos.');
    expect(pressed('Tom de pele')).toEqual(['Tom 1']);
    expect(useSession.getState().user?.avatar).toEqual(AVATAR);
  });
});
