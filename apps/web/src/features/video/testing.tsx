import {
  createDefaultOfficeMap,
  DEFAULT_AVATAR,
  idleMove,
  MEDIA_OFF,
  type ClothColorId,
  type OfficeSnapshot,
  type PlayerState,
  type TilePos,
} from '@vo/shared';
import type { ReactNode } from 'react';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import {
  createFakeOfficeMedia,
  FakeOfficeMediaProvider,
  FEEDS_OFF,
  type MediaFeeds,
  type MediaParticipant,
  type OfficeMedia,
  type VideoFeed,
} from '@/features/voice';

/** Apoio dos testes do Vídeo: a Ana num escritório falso, com quem estiver por perto. */

export const MAP = createDefaultOfficeMap();
export const AURORA = { type: 'zone', zoneId: 'meeting-a' } as const;
export const BOREAL = { type: 'zone', zoneId: 'meeting-b' } as const;
/** Um lugar dentro de cada sala privada do mapa padrão. */
const SEATS: Record<string, TilePos> = {
  'meeting-a': { x: 30, y: 5 },
  'meeting-b': { x: 30, y: 12 },
};

/** Nomes e a cor da camisa, que os testes usam para reconhecer o avatar de cada um. */
const PEOPLE: Record<string, [name: string, shirt: ClothColorId]> = {
  ana: ['Ana', 'teal'],
  bruno: ['Bruno', 'orange'],
  carla: ['Carla', 'pink'],
  davi: ['Davi', 'navy'],
  elisa: ['Elisa', 'yellow'],
  fabio: ['Fábio', 'red'],
  gabi: ['Gabi', 'green'],
  hugo: ['Hugo', 'white'],
};

export function player(userId: string, at: TilePos = MAP.spawn): PlayerState {
  const [displayName, shirt] = PEOPLE[userId]!;
  return {
    userId,
    displayName,
    avatar: { ...DEFAULT_AVATAR, shirt: { style: 'tshirt', color: shirt } },
    role: 'MEMBER',
    move: idleMove(at, 0),
    connected: true,
    media: MEDIA_OFF,
  };
}

/** Sessão da Ana, com todo mundo no escritório. `selfZoneId` também define onde ela está. */
export function officeSession(overrides: Partial<OfficeSession> = {}): OfficeSession {
  const at = SEATS[overrides.selfZoneId ?? ''] ?? MAP.spawn;
  return createFakeOfficeSession({
    snapshot: { office: { id: 'o1', name: 'Escritório Demo' }, map: MAP } as OfficeSnapshot,
    selfUserId: 'ana',
    players: new Map(
      Object.keys(PEOPLE).map((id) => [id, player(id, id === 'ana' ? at : undefined)]),
    ),
    ...overrides,
  });
}

/** Quem está na mesma sala de mídia: `{ bruno: { mic: true } }`. */
export function others(
  feeds: Record<string, Partial<MediaFeeds>>,
): ReadonlyMap<string, MediaParticipant> {
  return new Map(
    Object.entries(feeds).map(([userId, feed]) => [userId, { ...FEEDS_OFF, ...feed, userId }]),
  );
}

export function feeds(overrides: Partial<MediaFeeds>): MediaFeeds {
  return { ...FEEDS_OFF, ...overrides };
}

/** Imagem falsa que sabe em quais elementos está: serve para achar vazamento. */
export function trackedFeed(id: string): VideoFeed & { readonly elements: HTMLVideoElement[] } {
  const elements: HTMLVideoElement[] = [];
  return {
    id,
    elements,
    attach(element) {
      elements.push(element);
      element.dataset.feed = id;
      return () => {
        elements.splice(elements.indexOf(element), 1);
        if (element.dataset.feed === id) delete element.dataset.feed;
      };
    },
  };
}

export function Office({
  session = officeSession(),
  media = createFakeOfficeMedia(),
  children,
}: {
  session?: OfficeSession | undefined;
  media?: OfficeMedia | undefined;
  children: ReactNode;
}) {
  return (
    <FakeOfficeSessionProvider session={session}>
      <FakeOfficeMediaProvider media={media}>{children}</FakeOfficeMediaProvider>
    </FakeOfficeSessionProvider>
  );
}
