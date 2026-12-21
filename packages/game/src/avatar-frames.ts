import {
  AVATAR_SHEET,
  MS_PER_TILE,
  avatarFrameRect,
  type Direction,
  type MoveSample,
} from '@vo/shared';

/** Leitura da spritesheet de `@vo/avatar` (layout `AVATAR_SHEET`). */

/** Dois frames de caminhada por tile percorrido. */
export const WALK_FRAME_MS = MS_PER_TILE / 2;

/** Origem do sprite nos pés do avatar, alinhada ao centro do tile. */
export const AVATAR_ORIGIN = {
  x: AVATAR_SHEET.anchorX / AVATAR_SHEET.frameWidth,
  y: AVATAR_SHEET.anchorY / AVATAR_SHEET.frameHeight,
} as const;

/** Frame 0 parado; andando, 1–4 em ciclo a partir do início do movimento. */
export function walkFrame(sample: Pick<MoveSample, 'moving'>, elapsedMs: number): number {
  if (!sample.moving) return 0;
  const step = Math.floor(Math.max(0, elapsedMs) / WALK_FRAME_MS);
  return 1 + (step % (AVATAR_SHEET.framesPerDirection - 1));
}

export function frameKey(direction: Direction, frame: number): string {
  return `${direction}:${frame}`;
}

/** Os 20 frames da spritesheet com nome e retângulo, para registrar na textura. */
export function sheetFrames(): Array<{ key: string; x: number; y: number; w: number; h: number }> {
  return AVATAR_SHEET.directions.flatMap((direction) =>
    Array.from({ length: AVATAR_SHEET.framesPerDirection }, (_, frame) => ({
      key: frameKey(direction, frame),
      ...avatarFrameRect(direction, frame),
    })),
  );
}
