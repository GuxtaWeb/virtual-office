import type { Direction } from './iso.js';

/**
 * Layout da spritesheet de avatar gerada por `@vo/avatar` e lida por `@vo/game`.
 * Linha = direção (na ordem de `directions`); coluna = frame
 * (0 = parado, 1–4 = ciclo de caminhada). Escala 1x: o jogo amplia.
 */
export const AVATAR_SHEET = {
  frameWidth: 32,
  frameHeight: 64,
  /** Ponto dos pés dentro do frame, alinhado ao centro do tile. */
  anchorX: 16,
  anchorY: 60,
  directions: ['SE', 'SW', 'NW', 'NE'] as const satisfies readonly Direction[],
  framesPerDirection: 5,
} as const;

export const AVATAR_SHEET_WIDTH = AVATAR_SHEET.frameWidth * AVATAR_SHEET.framesPerDirection;
export const AVATAR_SHEET_HEIGHT = AVATAR_SHEET.frameHeight * AVATAR_SHEET.directions.length;

export function avatarFrameRect(
  direction: Direction,
  frame: number,
): { x: number; y: number; w: number; h: number } {
  const row = AVATAR_SHEET.directions.indexOf(direction);
  const col = Math.max(0, Math.min(AVATAR_SHEET.framesPerDirection - 1, Math.floor(frame)));
  return {
    x: col * AVATAR_SHEET.frameWidth,
    y: row * AVATAR_SHEET.frameHeight,
    w: AVATAR_SHEET.frameWidth,
    h: AVATAR_SHEET.frameHeight,
  };
}
