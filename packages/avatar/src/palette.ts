import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES, type AvatarAppearance } from '@vo/shared';
import type { Rgb } from './painter';

export const OUTLINE: Rgb = [27, 26, 38];
export const EYE: Rgb = [42, 32, 48];
export const WHITE: Rgb = [244, 244, 244];
export const LIGHT_GRAY: Rgb = [201, 204, 209];
export const LENS: Rgb = [30, 38, 54];
export const SHADOW: Rgb = [8, 10, 22];
const BLUSH: Rgb = [214, 92, 92];

/** Tons de um material: a cor exata da paleta e as variações para volume e detalhe. */
export interface Ramp {
  base: Rgb;
  /** Lado sem luz. */
  shade: Rgb;
  /** Brilho. */
  light: Rgb;
  /** Costuras e divisões. Fica visível mesmo em tecido quase preto. */
  line: Rgb;
}

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mistura `a` com `b` na proporção `f` (0 = só `a`). */
export function mix(a: Rgb, b: Rgb, f: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * f),
    Math.round(a[1] + (b[1] - a[1]) * f),
    Math.round(a[2] + (b[2] - a[2]) * f),
  ];
}

export function luminance(c: Rgb): number {
  return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
}

function rampOf(hex: string): Ramp {
  const base = hexToRgb(hex);
  const dark = luminance(base) < 0.2;
  return {
    base,
    shade: mix(base, OUTLINE, 0.24),
    light: mix(base, [255, 255, 255], dark ? 0.2 : 0.3),
    line: dark ? mix(base, [255, 255, 255], 0.16) : mix(base, OUTLINE, 0.45),
  };
}

export interface Palette {
  skin: Ramp;
  blush: Rgb;
  hair: Ramp;
  shirt: Ramp;
  pants: Ramp;
  shoes: Ramp;
  sole: Rgb;
  accessory: Ramp;
}

export function paletteOf(a: AvatarAppearance): Palette {
  const skinBase = rampOf(SKIN_TONES[a.skin]);
  // A pele sombreada puxa para o marrom, não para o azul do contorno.
  const skin: Ramp = { ...skinBase, shade: mix(skinBase.base, [110, 48, 40], 0.2) };
  const shoes = rampOf(CLOTH_COLORS[a.shoes.color]);
  return {
    skin,
    blush: mix(skin.base, BLUSH, 0.35),
    hair: rampOf(HAIR_COLORS[a.hair.color]),
    shirt: rampOf(CLOTH_COLORS[a.shirt.color]),
    pants: rampOf(CLOTH_COLORS[a.pants.color]),
    shoes,
    sole: luminance(shoes.base) > 0.8 ? LIGHT_GRAY : WHITE,
    accessory: rampOf(CLOTH_COLORS[a.accessory.color]),
  };
}
