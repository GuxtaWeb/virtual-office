import {
  AVATAR_SHEET,
  AVATAR_SHEET_HEIGHT,
  AVATAR_SHEET_WIDTH,
  avatarFrameRect,
  type AvatarAppearance,
  type Direction,
} from '@vo/shared';
import { FramePainter } from './painter';
import { OUTLINE, SHADOW, paletteOf } from './palette';
import { drawAccessory } from './parts/accessory';
import { drawBody } from './parts/body';
import { drawHair } from './parts/hair';
import { drawPants, drawShoes } from './parts/legs';
import { drawShirt } from './parts/shirt';
import { POSES, type View } from './pose';

/**
 * Compositor puro da spritesheet de avatar em pixel art.
 *
 * Desenha em camadas (corpo → calça → sapatos → camisa e braços → cabelo →
 * acessório), aplica o contorno de 1 px e a sombra no chão, no layout exato de
 * `AVATAR_SHEET`. Não depende de DOM: roda no Node e nos testes.
 */

/** Pixels RGBA, linha a linha, prontos para virar `ImageData`. */
export interface AvatarPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

const FW = AVATAR_SHEET.frameWidth;
const FH = AVATAR_SHEET.frameHeight;

function assertNever(value: never): never {
  throw new Error(`Direção de avatar desconhecida: ${String(value)}`);
}

function clampFrame(frame: number): number {
  if (!Number.isFinite(frame)) return 0;
  return Math.max(0, Math.min(AVATAR_SHEET.framesPerDirection - 1, Math.floor(frame)));
}

/** Desenha um frame na orientação base (olhando para a direita). */
function drawBaseFrame(
  a: AvatarAppearance,
  view: View,
  frame: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pose = POSES[frame]!;
  const c = paletteOf(a);
  const p = new FramePainter();
  drawBody(p, c, view, pose);
  drawPants(p, a.pants.style, c, view, pose);
  drawShoes(p, a.shoes.style, c, view, pose);
  drawShirt(p, a.shirt.style, c, view, pose);
  drawHair(p, a.hair.style, c, view, pose.bob, a.accessory.style === 'cap');
  drawAccessory(p, a.accessory.style, c, view, pose.bob);
  p.outline(OUTLINE);
  p.groundShadow(AVATAR_SHEET.anchorX, AVATAR_SHEET.anchorY, 12, 3, SHADOW, 80);
  return p.data;
}

function viewOf(direction: Direction): { view: View; mirror: boolean } {
  switch (direction) {
    case 'SE':
      return { view: 'front', mirror: false };
    case 'SW':
      return { view: 'front', mirror: true };
    case 'NE':
      return { view: 'back', mirror: false };
    case 'NW':
      return { view: 'back', mirror: true };
    default:
      return assertNever(direction);
  }
}

/** Copia um frame 32×64 para `target` em (ox, oy), espelhando na horizontal se pedido. */
function blit(
  target: Uint8ClampedArray,
  targetWidth: number,
  frame: Uint8ClampedArray,
  ox: number,
  oy: number,
  mirror: boolean,
): void {
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const sx = mirror ? FW - 1 - x : x;
      const si = (y * FW + sx) * 4;
      const ti = ((oy + y) * targetWidth + ox + x) * 4;
      target[ti] = frame[si]!;
      target[ti + 1] = frame[si + 1]!;
      target[ti + 2] = frame[si + 2]!;
      target[ti + 3] = frame[si + 3]!;
    }
  }
}

/** Spritesheet completa (160×256): linha = direção, coluna = frame (0 parado, 1–4 andando). */
export function composeAvatarSheet(a: AvatarAppearance): AvatarPixels {
  const width = AVATAR_SHEET_WIDTH;
  const height = AVATAR_SHEET_HEIGHT;
  const data = new Uint8ClampedArray(width * height * 4);
  const base = new Map<string, Uint8ClampedArray>();
  for (const direction of AVATAR_SHEET.directions) {
    const { view, mirror } = viewOf(direction);
    for (let frame = 0; frame < AVATAR_SHEET.framesPerDirection; frame++) {
      const key = `${view}:${frame}`;
      let pixels = base.get(key);
      if (!pixels) {
        pixels = drawBaseFrame(a, view, frame);
        base.set(key, pixels);
      }
      const r = avatarFrameRect(direction, frame);
      blit(data, width, pixels, r.x, r.y, mirror);
    }
  }
  return { width, height, data };
}

/** Um único frame (32×64). Frames fora de 0–4 são limitados à faixa válida. */
export function composeAvatarFrame(
  a: AvatarAppearance,
  direction: Direction,
  frame = 0,
): AvatarPixels {
  const { view, mirror } = viewOf(direction);
  const data = new Uint8ClampedArray(FW * FH * 4);
  blit(data, FW, drawBaseFrame(a, view, clampFrame(frame)), 0, 0, mirror);
  return { width: FW, height: FH, data };
}
