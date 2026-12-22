// @vitest-environment jsdom
import { createDefaultOfficeMap, type OfficeSnapshot } from '@vo/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import { api } from '@/lib/api';
import { createLiveKitConnection, type MediaConnection } from './livekit-connection';
import { useOfficeMedia } from './office-media';
import { OfficeMediaProvider } from './office-media-provider';

vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: vi.fn(async () => ({ url: 'ws://livekit', token: 'jwt', roomName: 'x' })),
}));
vi.mock('./livekit-connection', () => ({ createLiveKitConnection: vi.fn() }));

afterEach(cleanup);

const fakeConnection = () =>
  ({
    connect: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    people: new Map(),
    selfSpeaking: false,
    reconnecting: false,
    audioBlocked: false,
  }) as unknown as MediaConnection;

function Probe() {
  const { status, room } = useOfficeMedia();
  return <p>{`${status} ${room?.type ?? '-'}`}</p>;
}

describe('OfficeMediaProvider', () => {
  it('segue a sessão do escritório, pede o token à API e fecha ao sair da página', async () => {
    const connections: MediaConnection[] = [];
    vi.mocked(createLiveKitConnection).mockImplementation(() => {
      connections.push(fakeConnection());
      return connections.at(-1)!;
    });
    const session = createFakeOfficeSession({
      snapshot: {
        office: { id: 'o1', name: 'Escritório' },
        map: createDefaultOfficeMap(),
      } as OfficeSnapshot,
    });
    const tree = (value: OfficeSession) => (
      <StrictMode>
        <FakeOfficeSessionProvider session={value}>
          <OfficeMediaProvider>
            <Probe />
          </OfficeMediaProvider>
        </FakeOfficeSessionProvider>
      </StrictMode>
    );
    const { rerender, unmount } = render(tree(session));
    await act(async () => undefined);
    expect(screen.getByText('connected open')).toBeTruthy();
    expect(api).toHaveBeenLastCalledWith('/media/token', {
      body: { officeId: 'o1', room: { type: 'open' } },
    });

    rerender(tree({ ...session, selfZoneId: 'meeting-a' }));
    await act(async () => undefined);
    expect(screen.getByText('connected zone')).toBeTruthy();
    expect(api).toHaveBeenLastCalledWith('/media/token', {
      body: { officeId: 'o1', room: { type: 'zone', zoneId: 'meeting-a' } },
    });

    unmount();
    expect(connections.every((c) => vi.mocked(c.close).mock.calls.length > 0)).toBe(true);
  });
});
