// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import type { OfficeGame, OfficeGameOptions } from '@vo/game';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@vo/game', () => ({ createOfficeGame: vi.fn() }));

const { createOfficeGame } = await import('@vo/game');
const { useOfficeGame } = await import('./use-office-game');
const createMock = vi.mocked(createOfficeGame);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeGame(): OfficeGame {
  return {
    setMap: vi.fn(),
    setClockOffset: vi.fn(),
    upsertPlayer: vi.fn(),
    removePlayer: vi.fn(),
    setPlayerMove: vi.fn(),
    setPlayerSheet: vi.fn(),
    setPlayerConnected: vi.fn(),
    showSpeech: vi.fn(),
    setLockedZones: vi.fn(),
    setPlayerVoice: vi.fn(),
    setPaused: vi.fn(),
    getPlayerPosition: vi.fn(() => null),
    destroy: vi.fn(),
  };
}

let container: HTMLDivElement;
/** Como um `useRef`: o mesmo objeto em todas as renderizações. */
let containerRef: { current: HTMLDivElement | null };
const ref = () => containerRef;

beforeEach(() => {
  createMock.mockReset();
  container = document.createElement('div');
  document.body.append(container);
  containerRef = { current: container };
});

afterEach(() => {
  cleanup();
  container.remove();
});

describe('useOfficeGame', () => {
  it('no StrictMode sobe um motor só (a montagem descartada nem começa)', async () => {
    const game = fakeGame();
    createMock.mockResolvedValue(game);

    const { result } = renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }), {
      reactStrictMode: true,
    });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(result.current.game).toBe(game);
    expect(game.destroy).not.toHaveBeenCalled();
  });

  it('desmontar antes de começar não sobe o motor', async () => {
    createMock.mockResolvedValue(fakeGame());
    const { unmount } = renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }));
    unmount();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(createMock).not.toHaveBeenCalled();
  });

  it('passa o container e o usuário para o motor', async () => {
    createMock.mockReturnValue(new Promise(() => {}));
    renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    expect(createMock.mock.calls[0]![0]).toMatchObject({ parent: container, selfUserId: 'me' });
  });

  it('destrói o jogo que termina de carregar depois de desmontar', async () => {
    const pending = deferred<OfficeGame>();
    createMock.mockReturnValueOnce(pending.promise);
    const game = fakeGame();
    const { unmount } = renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }));
    await waitFor(() => expect(createMock).toHaveBeenCalledTimes(1));
    unmount();
    pending.resolve(game);
    await waitFor(() => expect(game.destroy).toHaveBeenCalledTimes(1));
  });

  it('destrói o jogo ao desmontar', async () => {
    const game = fakeGame();
    createMock.mockResolvedValueOnce(game);
    const { result, unmount } = renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }));
    await waitFor(() => expect(result.current.game).toBe(game));
    unmount();
    expect(game.destroy).toHaveBeenCalledTimes(1);
  });

  it('expõe o erro quando o motor não sobe', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    createMock.mockRejectedValueOnce(new Error('WebGL indisponível'));
    const { result } = renderHook(() => useOfficeGame(ref(), { selfUserId: 'me' }));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error?.message).toBe('WebGL indisponível');
    expect(result.current.game).toBeNull();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it('chama sempre o callback mais recente sem recriar o jogo', async () => {
    const game = fakeGame();
    createMock.mockResolvedValueOnce(game);
    const a = vi.fn();
    const b = vi.fn();
    const { result, rerender } = renderHook(
      ({ onTileClick }) => useOfficeGame(ref(), { selfUserId: 'me', onTileClick }),
      { initialProps: { onTileClick: a } },
    );
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ onTileClick: b });

    const opts = createMock.mock.calls[0]![0] as OfficeGameOptions;
    opts.onTileClick?.({ x: 3, y: 4 });
    expect(b).toHaveBeenCalledWith({ x: 3, y: 4 });
    expect(a).not.toHaveBeenCalled();
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it('não sobe o motor sem container', async () => {
    renderHook(() => useOfficeGame({ current: null }, { selfUserId: 'me' }));
    await new Promise((r) => setTimeout(r, 0));
    expect(createMock).not.toHaveBeenCalled();
  });
});
