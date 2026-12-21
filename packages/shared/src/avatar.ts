import { z } from 'zod';

/** Tons de pele (id → cor). */
export const SKIN_TONES = {
  'skin-1': '#fde3cf',
  'skin-2': '#f6cfa9',
  'skin-3': '#e8b48a',
  'skin-4': '#d39a6a',
  'skin-5': '#b97d4f',
  'skin-6': '#9a6038',
  'skin-7': '#7a4526',
  'skin-8': '#55301a',
} as const;
export type SkinToneId = keyof typeof SKIN_TONES;

export const HAIR_COLORS = {
  black: '#1f1a17',
  'dark-brown': '#3d2618',
  brown: '#6b4226',
  auburn: '#8e3b1f',
  ginger: '#c8692c',
  blonde: '#e3c16f',
  platinum: '#efe6cf',
  gray: '#9a9a9a',
  blue: '#3b6fd8',
  pink: '#e06aa6',
} as const;
export type HairColorId = keyof typeof HAIR_COLORS;

export const CLOTH_COLORS = {
  white: '#f4f4f4',
  'light-gray': '#c9ccd1',
  charcoal: '#3a3f47',
  black: '#1d1f23',
  navy: '#243b6b',
  blue: '#2f6fdb',
  sky: '#6db7ea',
  teal: '#1f9e8f',
  green: '#3e9b4f',
  olive: '#6f7d3a',
  yellow: '#f2c94c',
  orange: '#f2994a',
  red: '#d64545',
  burgundy: '#7d2338',
  purple: '#7b4fc9',
  pink: '#e889b5',
} as const;
export type ClothColorId = keyof typeof CLOTH_COLORS;

/** Estilos de cada camada. A arte de cada id é desenhada em `@vo/avatar`. */
export const AVATAR_STYLES = {
  hair: ['none', 'short', 'buzz', 'long', 'bun', 'curly', 'spiky', 'ponytail'],
  shirt: ['tshirt', 'longsleeve', 'hoodie', 'polo', 'tank', 'blazer', 'sweater', 'stripes'],
  pants: ['jeans', 'chinos', 'shorts', 'skirt', 'joggers'],
  shoes: ['sneakers', 'boots', 'loafers', 'sandals'],
  accessory: ['none', 'glasses', 'sunglasses', 'cap', 'headphones'],
} as const;
export type HairStyle = (typeof AVATAR_STYLES.hair)[number];
export type ShirtStyle = (typeof AVATAR_STYLES.shirt)[number];
export type PantsStyle = (typeof AVATAR_STYLES.pants)[number];
export type ShoesStyle = (typeof AVATAR_STYLES.shoes)[number];
export type AccessoryStyle = (typeof AVATAR_STYLES.accessory)[number];

function keysOf<T extends Record<string, string>>(
  obj: T,
): [keyof T & string, ...(keyof T & string)[]] {
  return Object.keys(obj) as [keyof T & string, ...(keyof T & string)[]];
}

const skinIds = keysOf(SKIN_TONES);
const hairColorIds = keysOf(HAIR_COLORS);
const clothColorIds = keysOf(CLOTH_COLORS);

const clothPart = <S extends readonly [string, ...string[]]>(styles: S) =>
  z.object({ style: z.enum(styles), color: z.enum(clothColorIds) });

export const avatarAppearanceSchema = z.object({
  skin: z.enum(skinIds),
  hair: z.object({ style: z.enum(AVATAR_STYLES.hair), color: z.enum(hairColorIds) }),
  shirt: clothPart(AVATAR_STYLES.shirt),
  pants: clothPart(AVATAR_STYLES.pants),
  shoes: clothPart(AVATAR_STYLES.shoes),
  accessory: clothPart(AVATAR_STYLES.accessory),
});
export type AvatarAppearance = z.infer<typeof avatarAppearanceSchema>;

export const DEFAULT_AVATAR: AvatarAppearance = {
  skin: 'skin-3',
  hair: { style: 'short', color: 'brown' },
  shirt: { style: 'tshirt', color: 'blue' },
  pants: { style: 'jeans', color: 'navy' },
  shoes: { style: 'sneakers', color: 'white' },
  accessory: { style: 'none', color: 'black' },
};

/** Aparência aleatória válida (usada no cadastro). */
export function randomAvatar(rng: () => number = Math.random): AvatarAppearance {
  const pick = <T>(items: readonly T[]): T =>
    items[Math.min(items.length - 1, Math.floor(rng() * items.length))]!;
  return {
    skin: pick(skinIds),
    hair: { style: pick(AVATAR_STYLES.hair), color: pick(hairColorIds) },
    shirt: { style: pick(AVATAR_STYLES.shirt), color: pick(clothColorIds) },
    pants: { style: pick(AVATAR_STYLES.pants), color: pick(clothColorIds) },
    shoes: { style: pick(AVATAR_STYLES.shoes), color: pick(clothColorIds) },
    accessory: { style: pick(AVATAR_STYLES.accessory), color: pick(clothColorIds) },
  };
}
