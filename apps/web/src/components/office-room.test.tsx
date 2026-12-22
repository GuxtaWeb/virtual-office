// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  createDefaultOfficeMap,
  DEFAULT_AVATAR,
  MEDIA_OFF,
  type OfficeRole,
  type PlayerState,
} from '@vo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import { createFakeOfficeMedia, FakeOfficeMediaProvider } from '@/features/voice';
import { OfficeRoom } from './office-room';

// O jogo e o editor precisam de WebGL: aqui só interessa qual dos dois está na tela.
vi.mock('@/features/office', () => ({ OfficeView: () => <div data-testid="jogo" /> }));
vi.mock('@/features/map-editor', () => ({
  MapEditor: ({ onClose }: { onClose(): void }) => (
    <section aria-label="Editor de mapa">
      <button type="button" onClick={onClose}>
        Fechar
      </button>
    </section>
  ),
}));

afterEach(cleanup);

const map = createDefaultOfficeMap();

function renderRoom(role: OfficeRole) {
  const ana: PlayerState = {
    userId: 'ana',
    displayName: 'Ana',
    avatar: DEFAULT_AVATAR,
    role,
    move: { from: map.spawn, path: [], startedAt: 0, direction: 'SE' },
    connected: true,
    media: MEDIA_OFF,
  };
  const media = createFakeOfficeMedia();
  const tree = (overrides: Partial<OfficeSession>) => (
    <FakeOfficeSessionProvider
      session={createFakeOfficeSession({
        snapshot: {
          office: { id: 'demo-office', name: 'Escritório Demo' },
          mapVersion: 1,
          map,
          selfUserId: 'ana',
          players: [ana],
          lockedZoneIds: [],
          serverTime: 0,
        },
        selfUserId: 'ana',
        players: new Map([['ana', ana]]),
        ...overrides,
      })}
    >
      <FakeOfficeMediaProvider media={media}>
        <OfficeRoom />
      </FakeOfficeMediaProvider>
    </FakeOfficeSessionProvider>
  );
  const view = render(tree({}));
  return { update: (overrides: Partial<OfficeSession>) => view.rerender(tree(overrides)) };
}

const editor = () => screen.queryByRole('region', { name: 'Editor de mapa' });
const editButton = () => screen.queryByRole('button', { name: 'Editar mapa' });

describe('OfficeRoom', () => {
  it.each(['OWNER', 'ADMIN'] as const)('%s abre o editor no lugar do jogo, e volta', (role) => {
    renderRoom(role);
    expect(screen.getByTestId('jogo')).toBeTruthy();

    fireEvent.click(editButton()!);
    expect(editor()).toBeTruthy();
    expect(screen.queryByTestId('jogo')).toBeNull();
    expect(editButton()).toBeNull();
    // A conversa continua: a barra de voz e o chat não saem.
    expect(screen.getByRole('complementary', { name: 'Chat' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(editor()).toBeNull();
    expect(screen.getByTestId('jogo')).toBeTruthy();
  });

  it('MEMBER não tem o botão', () => {
    renderRoom('MEMBER');
    expect(editButton()).toBeNull();
    expect(screen.getByRole('link', { name: 'Pessoas' }).getAttribute('href')).toBe(
      '/admin/demo-office',
    );
  });

  it('quem perde o escritório no meio da edição vê o aviso, e não o editor', () => {
    const room = renderRoom('OWNER');
    fireEvent.click(editButton()!);
    room.update({ status: 'reconnecting' });
    expect(editor()).toBeTruthy(); // uma queda de rede não joga a edição fora
    room.update({ status: 'error' });
    expect(editor()).toBeNull();
    expect(screen.getByTestId('jogo')).toBeTruthy();
  });
});
