// @vitest-environment jsdom
import { DEFAULT_AVATAR, MEDIA_OFF, createDefaultOfficeMap, idleMove } from '@vo/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeSocket } from './fake-socket';

const sockets: FakeSocket[] = [];

vi.mock('@/lib/socket', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/socket')>();
  return {
    ...actual,
    connectOfficeSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket.asSocket();
    },
  };
});

const { OfficeSessionProvider, useOfficeSession } = await import('./office-session');

afterEach(() => {
  cleanup();
  sockets.splice(0);
});

function Probe() {
  const session = useOfficeSession();
  return (
    <p>
      {session.status} | {session.snapshot?.office.name ?? '-'} |{' '}
      {[...session.players.keys()].join(',')}
    </p>
  );
}

const map = createDefaultOfficeMap();
const snapshot = {
  office: { id: 'office-1', name: 'Escritório Demo' },
  mapVersion: 1,
  map,
  selfUserId: 'ana',
  players: [
    {
      userId: 'ana',
      displayName: 'Ana',
      avatar: DEFAULT_AVATAR,
      role: 'OWNER' as const,
      move: idleMove(map.spawn, 0),
      connected: true,
      media: MEDIA_OFF,
    },
  ],
  lockedZoneIds: [],
  serverTime: Date.now(),
};

describe('OfficeSessionProvider', () => {
  it('conecta, entra no escritório e entrega a sessão a quem está dentro (StrictMode)', async () => {
    render(
      <StrictMode>
        <OfficeSessionProvider officeId="office-1">
          <Probe />
        </OfficeSessionProvider>
      </StrictMode>,
    );
    expect(screen.getByText(/connecting/)).toBeTruthy();

    // No StrictMode a primeira montagem é desfeita: só o último socket vale.
    const socket = sockets.at(-1)!;
    expect(sockets.slice(0, -1).every((s) => !s.connected)).toBe(true);
    await act(async () => {
      socket.serverConnect();
      socket.respond('office:join', { ok: true, data: snapshot });
    });
    expect(screen.getByText('joined | Escritório Demo | ana')).toBeTruthy();

    await act(async () => {
      socket.serverEmit('player:joined', { ...snapshot.players[0], userId: 'bruno' });
    });
    expect(screen.getByText('joined | Escritório Demo | ana,bruno')).toBeTruthy();
  });

  it('ao desmontar, avisa a saída e desliga o socket', async () => {
    const { unmount } = render(
      <OfficeSessionProvider officeId="office-1">
        <Probe />
      </OfficeSessionProvider>,
    );
    const socket = sockets.at(-1)!;
    await act(async () => socket.serverConnect());
    unmount();
    await act(async () => void socket.respond('office:leave', { ok: true, data: null }));
    expect(socket.connected).toBe(false);
  });
});
