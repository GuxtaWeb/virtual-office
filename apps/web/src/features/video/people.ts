import { DEFAULT_AVATAR, type AvatarAppearance } from '@vo/shared';
import type { OfficeSession } from '@/features/realtime';
import type { MediaFeeds, OfficeMedia } from '@/features/voice';

/** Alguém na mesma sala de mídia: o que transmite, mais o nome e o avatar. */
export interface Person extends MediaFeeds {
  readonly userId: string;
  readonly name: string;
  readonly isSelf: boolean;
  readonly avatar: AvatarAppearance;
}

/**
 * A própria pessoa e os outros na sala de mídia. Ela vem primeiro e os outros por nome, para
 * ninguém trocar de lugar quando alguém cai e volta. Quem está na conversa aparece sempre, mesmo
 * que o escritório ainda não saiba quem é.
 */
export function peopleInMedia(
  { players, selfUserId }: Pick<OfficeSession, 'players' | 'selfUserId'>,
  { self, others }: Pick<OfficeMedia, 'self' | 'others'>,
): Person[] {
  const person = (userId: string, feeds: MediaFeeds, isSelf: boolean): Person => {
    const player = players.get(userId);
    return {
      userId,
      name: player?.displayName ?? 'Pessoa',
      isSelf,
      avatar: player?.avatar ?? DEFAULT_AVATAR,
      mic: feeds.mic,
      speaking: feeds.speaking,
      camera: feeds.camera,
      screen: feeds.screen,
    };
  };
  const rest = [...others.values()]
    .map((other) => person(other.userId, other, false))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.userId.localeCompare(b.userId));
  return selfUserId ? [person(selfUserId, self, true), ...rest] : rest;
}

/** Como a pessoa aparece escrita nas telas: "Você" ou o nome. */
export function shortName(person: Person): string {
  return person.isSelf ? 'Você' : person.name;
}

/** Nome acessível da câmera de alguém. O E2E procura por estes textos. */
export function cameraLabel(person: Person): string {
  if (!person.camera) return `${shortName(person)}, câmera desligada`;
  return person.isSelf ? 'Sua câmera' : `Câmera de ${person.name}`;
}

/** Nome acessível da tela de alguém. O E2E procura por estes textos. */
export function screenLabel(person: Person): string {
  return person.isSelf ? 'Sua tela' : `Tela de ${person.name}`;
}
