import {
  AVATAR_SHEET,
  AVATAR_STYLES,
  CLOTH_COLORS,
  DEFAULT_AVATAR,
  HAIR_COLORS,
  SKIN_TONES,
  type AvatarAppearance,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { composeAvatarFrame, type AvatarPixels } from './compose';

const { directions, framesPerDirection, anchorY, frameWidth: FW, frameHeight: FH } = AVATAR_SHEET;

const OUTLINE = '#1b1a26';

function hexAt(p: AvatarPixels, x: number, y: number): string {
  const i = (y * p.width + x) * 4;
  return `#${[p.data[i]!, p.data[i + 1]!, p.data[i + 2]!]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;
}

function alphaAt(p: AvatarPixels, x: number, y: number): number {
  if (x < 0 || y < 0 || x >= p.width || y >= p.height) return 0;
  return p.data[(y * p.width + x) * 4 + 3]!;
}

function hasColor(p: AvatarPixels, hex: string): boolean {
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (alphaAt(p, x, y) === 255 && hexAt(p, x, y) === hex) return true;
    }
  }
  return false;
}

const key = (p: AvatarPixels) => p.data.join(',');

type Layer = keyof typeof AVATAR_STYLES;

const withStyle = (layer: Layer, style: string, base: AvatarAppearance = DEFAULT_AVATAR) =>
  ({ ...base, [layer]: { ...base[layer], style } }) as AvatarAppearance;

const ALL_STYLES = (Object.keys(AVATAR_STYLES) as Layer[]).flatMap((layer) =>
  AVATAR_STYLES[layer].map((style) => ({ layer, style })),
);

describe('estilos', () => {
  for (const layer of Object.keys(AVATAR_STYLES) as Layer[]) {
    it(`cada estilo de ${layer} é distinto dos outros, em todas as direções`, () => {
      for (const direction of directions) {
        const frames = AVATAR_STYLES[layer].map((style) =>
          key(composeAvatarFrame(withStyle(layer, style), direction)),
        );
        expect(new Set(frames).size, direction).toBe(AVATAR_STYLES[layer].length);
      }
    });
  }

  it('o boné não esconde o coque nem o rabo de cavalo', () => {
    const capped = withStyle('accessory', 'cap');
    for (const direction of directions) {
      const none = key(composeAvatarFrame(withStyle('hair', 'none', capped), direction));
      const short = key(composeAvatarFrame(withStyle('hair', 'short', capped), direction));
      for (const style of ['bun', 'ponytail'] as const) {
        const got = key(composeAvatarFrame(withStyle('hair', style, capped), direction));
        expect(got, `${style} ${direction}`).not.toBe(none);
        expect(got, `${style} ${direction}`).not.toBe(short);
      }
    }
  });
});

describe('paletas', () => {
  const base = DEFAULT_AVATAR;

  it('cada tom de pele aparece na cor exata', () => {
    for (const [skin, hex] of Object.entries(SKIN_TONES)) {
      const frame = composeAvatarFrame({ ...base, skin } as AvatarAppearance, 'SE');
      expect(hasColor(frame, hex), skin).toBe(true);
    }
  });

  it('cada cor de cabelo aparece em todos os penteados', () => {
    for (const style of AVATAR_STYLES.hair.filter((s) => s !== 'none' && s !== 'buzz')) {
      for (const [color, hex] of Object.entries(HAIR_COLORS)) {
        const look = { ...base, hair: { style, color } } as AvatarAppearance;
        for (const direction of directions) {
          expect(hasColor(composeAvatarFrame(look, direction), hex), `${style} ${color}`).toBe(
            true,
          );
        }
      }
    }
  });

  it('cada cor de roupa aparece em todas as peças, em todas as direções', () => {
    for (const { layer, style } of ALL_STYLES) {
      if (layer === 'hair' || style === 'none') continue;
      for (const [color, hex] of Object.entries(CLOTH_COLORS)) {
        // Lentes escuras: nas costas os óculos mostram só as hastes, mas na cor da armação.
        const look = { ...base, [layer]: { style, color } } as AvatarAppearance;
        for (const direction of directions) {
          const frame = composeAvatarFrame(look, direction);
          expect(hasColor(frame, hex), `${layer} ${style} ${color} ${direction}`).toBe(true);
        }
      }
    }
  });
});

describe('acabamento de pixel art', () => {
  const looks = ALL_STYLES.map(({ layer, style }) => ({
    name: `${layer}:${style}`,
    look: withStyle(layer, style),
  }));

  it('a silhueta tem contorno escuro de 1 px e não é cortada pela borda do frame', () => {
    for (const { name, look } of looks) {
      for (const direction of directions) {
        for (let f = 0; f < framesPerDirection; f++) {
          const p = composeAvatarFrame(look, direction, f);
          for (let y = 0; y < FH; y++) {
            for (let x = 0; x < FW; x++) {
              if (alphaAt(p, x, y) !== 255) continue;
              const edge = [
                alphaAt(p, x - 1, y),
                alphaAt(p, x + 1, y),
                alphaAt(p, x, y - 1),
                alphaAt(p, x, y + 1),
              ].some((a) => a !== 255);
              if (edge && hexAt(p, x, y) !== OUTLINE) {
                expect.fail(`${name} ${direction}/${f}: sem contorno em (${x}, ${y})`);
              }
            }
          }
        }
      }
    }
  });

  it('tem uma sombra translúcida no chão que termina em anchorY', () => {
    for (const direction of directions) {
      for (let f = 0; f < framesPerDirection; f++) {
        const p = composeAvatarFrame(DEFAULT_AVATAR, direction, f);
        const shadow: number[] = [];
        for (let y = 0; y < FH; y++) {
          for (let x = 0; x < FW; x++) {
            const a = alphaAt(p, x, y);
            if (a > 0 && a < 255) shadow.push(y);
          }
        }
        expect(shadow.length, `${direction}/${f}`).toBeGreaterThan(20);
        expect(Math.max(...shadow)).toBe(anchorY);
      }
    }
  });

  it('os 5 frames de cada direção são todos diferentes entre si', () => {
    for (const direction of directions) {
      const frames = Array.from({ length: framesPerDirection }, (_, f) =>
        key(composeAvatarFrame(DEFAULT_AVATAR, direction, f)),
      );
      expect(new Set(frames).size, direction).toBe(framesPerDirection);
    }
  });

  it('NE e NW mostram as costas: os olhos só aparecem de frente', () => {
    const EYE = '#2a2030';
    for (const direction of directions) {
      const p = composeAvatarFrame(DEFAULT_AVATAR, direction);
      expect(hasColor(p, EYE), direction).toBe(direction === 'SE' || direction === 'SW');
    }
  });
});
