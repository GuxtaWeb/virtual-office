// @vitest-environment jsdom
import { cleanup, render, renderHook, screen } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { OfficeView } from '@/features/office';
import {
  createFakeOfficeSession,
  createIdleOfficeSession,
  FakeOfficeSessionProvider,
  useOfficeSession,
  type OfficeSession,
} from './index';

afterEach(cleanup);

class CatchError extends Component<{ children: ReactNode }, { message: string | null }> {
  override state = { message: null as string | null };
  static getDerivedStateFromError(error: Error) {
    return { message: error.message };
  }
  override render() {
    return this.state.message ?? this.props.children;
  }
}

function withSession(session: OfficeSession) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <FakeOfficeSessionProvider session={session}>{children}</FakeOfficeSessionProvider>;
  };
}

describe('useOfficeSession', () => {
  it('fora do provider, falha com uma mensagem que diz o que falta', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    function Probe() {
      useOfficeSession();
      return null;
    }
    render(
      <CatchError>
        <Probe />
      </CatchError>,
    );
    expect(screen.getByText(/precisa estar dentro de <OfficeSessionProvider>/)).toBeTruthy();
  });

  it('dentro do FakeOfficeSessionProvider, devolve a sessão falsa', () => {
    const session = createFakeOfficeSession({ selfUserId: 'demo-ana' });
    const { result } = renderHook(() => useOfficeSession(), { wrapper: withSession(session) });
    expect(result.current).toBe(session);
    expect(result.current.status).toBe('joined');
    expect(result.current.selfUserId).toBe('demo-ana');
  });
});

describe('createIdleOfficeSession', () => {
  it('começa conectando e vazia, e recusa as ações com ApiError', async () => {
    const session = createIdleOfficeSession();
    expect(session.status).toBe('connecting');
    expect(session.players.size).toBe(0);
    expect(session.lockedZoneIds.size).toBe(0);
    await expect(session.move({ x: 1, y: 1 })).rejects.toBeInstanceOf(ApiError);
    await expect(session.setZoneLock('meeting-a', true)).rejects.toBeInstanceOf(ApiError);
    await expect(
      session.setMediaState({ mic: true, camera: false, screen: false }),
    ).rejects.toMatchObject({ status: 0, code: 'INTERNAL' });
    const off = session.on('chat:message', () => {});
    expect(off).toBeTypeOf('function');
    off();
  });
});

describe('OfficeView (stub)', () => {
  it('mostra o estado da conexão e a mensagem do erro', () => {
    const { rerender } = render(<OfficeView />, {
      wrapper: withSession(createIdleOfficeSession()),
    });
    expect(screen.getByText('Conectando ao escritório…')).toBeTruthy();

    const error = new ApiError(404, 'NOT_FOUND', 'Escritório não encontrado.');
    rerender(
      <FakeOfficeSessionProvider session={createFakeOfficeSession({ status: 'error', error })}>
        <OfficeView />
      </FakeOfficeSessionProvider>,
    );
    expect(screen.getByText('Escritório não encontrado.')).toBeTruthy();
  });
});
