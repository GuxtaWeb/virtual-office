import { DEFAULT_AVATAR, type AvatarAppearance, type PlayerState } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { fakeVideoFeed, FEEDS_OFF, type MediaFeeds, type MediaParticipant } from '@/features/voice';
import { cameraLabel, peopleInMedia, screenLabel } from './people';

const RED: AvatarAppearance = { ...DEFAULT_AVATAR, shirt: { style: 'polo', color: 'red' } };

const player = (userId: string, displayName: string, avatar = DEFAULT_AVATAR) =>
  ({ userId, displayName, avatar }) as PlayerState;

const players = new Map(
  [player('ana', 'Ana'), player('edu', 'Édu'), player('bruno', 'Bruno', RED)].map((p) => [
    p.userId,
    p,
  ]),
);

const others = (...list: (Partial<MediaFeeds> & { userId: string })[]) =>
  new Map<string, MediaParticipant>(list.map((p) => [p.userId, { ...FEEDS_OFF, ...p }]));

describe('peopleInMedia', () => {
  it('a própria pessoa primeiro e os outros por nome, seja qual for a ordem de chegada', () => {
    const people = peopleInMedia(
      { players, selfUserId: 'ana' },
      { self: { ...FEEDS_OFF, mic: true }, others: others({ userId: 'edu' }, { userId: 'bruno' }) },
    );
    expect(people.map((p) => p.name)).toEqual(['Ana', 'Bruno', 'Édu']);
    expect(people.map((p) => p.isSelf)).toEqual([true, false, false]);
    expect(people[0]).toMatchObject({ mic: true, camera: null });
    expect(people[1]!.avatar).toBe(RED);
  });

  it('quem está na conversa e não está na lista do escritório aparece mesmo assim', () => {
    const [, stranger] = peopleInMedia(
      { players, selfUserId: 'ana' },
      { self: FEEDS_OFF, others: others({ userId: 'fantasma', mic: true }) },
    );
    expect(stranger).toMatchObject({ name: 'Pessoa', avatar: DEFAULT_AVATAR, mic: true });
  });

  it('antes de saber quem sou eu, só os outros', () => {
    const people = peopleInMedia(
      { players, selfUserId: null },
      { self: FEEDS_OFF, others: others({ userId: 'bruno' }) },
    );
    expect(people.map((p) => p.userId)).toEqual(['bruno']);
  });
});

describe('nomes acessíveis', () => {
  const camera = fakeVideoFeed('cam');
  const [ana, bruno] = peopleInMedia(
    { players, selfUserId: 'ana' },
    { self: FEEDS_OFF, others: others({ userId: 'bruno' }) },
  );

  it('são os que o plano fixou para o E2E', () => {
    expect(cameraLabel({ ...bruno!, camera })).toBe('Câmera de Bruno');
    expect(cameraLabel(bruno!)).toBe('Bruno, câmera desligada');
    expect(screenLabel(bruno!)).toBe('Tela de Bruno');
    expect(cameraLabel({ ...ana!, camera })).toBe('Sua câmera');
    expect(cameraLabel(ana!)).toBe('Você, câmera desligada');
    expect(screenLabel(ana!)).toBe('Sua tela');
  });
});
