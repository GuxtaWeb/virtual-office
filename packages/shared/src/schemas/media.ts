import { z } from 'zod';
import { zoneIdSchema } from '../map.js';

export const mediaRoomSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('open') }),
  z.object({ type: z.literal('zone'), zoneId: zoneIdSchema }),
]);
export type MediaRoom = z.infer<typeof mediaRoomSchema>;

export const mediaTokenInputSchema = z.object({
  officeId: z.string().min(1).max(64),
  room: mediaRoomSchema,
});
export type MediaTokenInput = z.infer<typeof mediaTokenInputSchema>;

export interface MediaTokenResponse {
  /** URL do servidor LiveKit. */
  url: string;
  token: string;
  roomName: string;
}

/** Nome da sala LiveKit: `office:{id}:open` ou `office:{id}:zone:{zoneId}`. */
export function mediaRoomName(officeId: string, room: MediaRoom): string {
  return room.type === 'open'
    ? `office:${officeId}:open`
    : `office:${officeId}:zone:${room.zoneId}`;
}

export const mediaStateSchema = z.object({
  mic: z.boolean(),
  camera: z.boolean(),
  screen: z.boolean(),
});
export type MediaState = z.infer<typeof mediaStateSchema>;

export const MEDIA_OFF: MediaState = { mic: false, camera: false, screen: false };
