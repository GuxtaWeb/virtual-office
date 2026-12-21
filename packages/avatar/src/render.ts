import type { AvatarAppearance, Direction } from '@vo/shared';
import { composeAvatarFrame, composeAvatarSheet, type AvatarPixels } from './compose';

/**
 * Parte de DOM do `@vo/avatar`: transforma os pixels do compositor num
 * `HTMLCanvasElement`. Só roda no navegador (chame dentro de `useEffect` ou de
 * handlers, nunca durante a renderização no servidor).
 */

/** Copia pixels RGBA para um canvas novo do mesmo tamanho. */
export function pixelsToCanvas(pixels: AvatarPixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não oferece canvas 2D para desenhar o avatar.');
  const image = ctx.createImageData(pixels.width, pixels.height);
  image.data.set(pixels.data);
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Spritesheet completa no layout `AVATAR_SHEET` (160×256), pronta para virar textura no Phaser. */
export function renderAvatarSheet(a: AvatarAppearance): HTMLCanvasElement {
  return pixelsToCanvas(composeAvatarSheet(a));
}

/** Um frame (32×64) para pré-visualização, por exemplo no editor de avatar. */
export function renderAvatarPreview(
  a: AvatarAppearance,
  direction: Direction,
  frame = 0,
): HTMLCanvasElement {
  return pixelsToCanvas(composeAvatarFrame(a, direction, frame));
}
