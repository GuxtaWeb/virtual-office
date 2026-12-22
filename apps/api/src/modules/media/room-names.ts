import { mediaRoomName, zoneIdSchema, type MediaRoom } from '@vo/shared';

/** Uma sala de mídia de um escritório, na sua época (quantas vezes já trocou de nome). */
export interface MediaRoomRef {
  officeId: string;
  room: MediaRoom;
  epoch: number;
}

const ROOM_NAME = /^office:([^:#\s]+):(?:open|zone:([^:#\s]+))(?:#([1-9]\d*))?$/;

/**
 * Nome da sala no LiveKit: o prefixo do ambiente (`LIVEKIT_ROOM_PREFIX`), o `mediaRoomName` do
 * contrato e, depois de uma troca de nome, `#` e a época.
 */
export function liveKitRoomName(prefix: string, { officeId, room, epoch }: MediaRoomRef): string {
  const name = `${prefix}${mediaRoomName(officeId, room)}`;
  return epoch > 0 ? `${name}#${epoch}` : name;
}

/**
 * Desfaz `liveKitRoomName`. `null` para toda sala que não é deste ambiente: vários dividem um
 * servidor LiveKit, e a guarda não pode mexer nas salas dos outros.
 */
export function parseLiveKitRoomName(prefix: string, name: string): MediaRoomRef | null {
  if (!name.startsWith(prefix)) return null;
  const match = ROOM_NAME.exec(name.slice(prefix.length));
  if (!match) return null;
  const [, officeId = '', zoneId, epoch] = match;
  if (zoneId !== undefined && !zoneIdSchema.safeParse(zoneId).success) return null;
  return {
    officeId,
    room: zoneId === undefined ? { type: 'open' } : { type: 'zone', zoneId },
    epoch: epoch === undefined ? 0 : Number(epoch),
  };
}
