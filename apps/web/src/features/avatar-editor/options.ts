import {
  AVATAR_STYLES,
  CLOTH_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  type AccessoryStyle,
  type AvatarAppearance,
  type ClothColorId,
  type HairColorId,
  type HairStyle,
  type PantsStyle,
  type ShirtStyle,
  type ShoesStyle,
  type SkinToneId,
} from '@vo/shared';

/** Abas do editor: peças e paleta de cada camada, com os nomes em pt-BR. */

export interface Swatch {
  id: string;
  label: string;
  hex: string;
}

export interface Piece {
  id: string;
  label: string;
}

export interface EditorTab {
  id: 'body' | 'hair' | 'shirt' | 'pants' | 'shoes' | 'accessory';
  label: string;
  pieces?: {
    title: string;
    items: readonly Piece[];
    selected(a: AvatarAppearance): string;
    apply(a: AvatarAppearance, id: string): AvatarAppearance;
  };
  palette: {
    title: string;
    items: readonly Swatch[];
    selected(a: AvatarAppearance): string;
    apply(a: AvatarAppearance, id: string): AvatarAppearance;
  };
}

const HAIR_STYLE_LABELS: Record<HairStyle, string> = {
  none: 'Careca',
  short: 'Curto',
  buzz: 'Raspado',
  long: 'Longo',
  bun: 'Coque',
  curly: 'Cacheado',
  spiky: 'Espetado',
  ponytail: 'Rabo de cavalo',
};

const SHIRT_LABELS: Record<ShirtStyle, string> = {
  tshirt: 'Camiseta',
  longsleeve: 'Manga longa',
  hoodie: 'Moletom',
  polo: 'Polo',
  tank: 'Regata',
  blazer: 'Blazer',
  sweater: 'Suéter',
  stripes: 'Listrada',
};

const PANTS_LABELS: Record<PantsStyle, string> = {
  jeans: 'Jeans',
  chinos: 'Sarja',
  shorts: 'Bermuda',
  skirt: 'Saia',
  joggers: 'Jogger',
};

const SHOES_LABELS: Record<ShoesStyle, string> = {
  sneakers: 'Tênis',
  boots: 'Bota',
  loafers: 'Mocassim',
  sandals: 'Sandália',
};

const ACCESSORY_LABELS: Record<AccessoryStyle, string> = {
  none: 'Nenhum',
  glasses: 'Óculos',
  sunglasses: 'Óculos escuros',
  cap: 'Boné',
  headphones: 'Fones',
};

const HAIR_COLOR_LABELS: Record<HairColorId, string> = {
  black: 'Preto',
  'dark-brown': 'Castanho escuro',
  brown: 'Castanho',
  auburn: 'Acaju',
  ginger: 'Ruivo',
  blonde: 'Loiro',
  platinum: 'Platinado',
  gray: 'Grisalho',
  blue: 'Azul',
  pink: 'Rosa',
};

const CLOTH_COLOR_LABELS: Record<ClothColorId, string> = {
  white: 'Branco',
  'light-gray': 'Cinza claro',
  charcoal: 'Grafite',
  black: 'Preto',
  navy: 'Marinho',
  blue: 'Azul',
  sky: 'Azul-céu',
  teal: 'Turquesa',
  green: 'Verde',
  olive: 'Oliva',
  yellow: 'Amarelo',
  orange: 'Laranja',
  red: 'Vermelho',
  burgundy: 'Vinho',
  purple: 'Roxo',
  pink: 'Rosa',
};

function swatches<K extends string>(
  palette: Record<K, string>,
  label: (id: K) => string,
): Swatch[] {
  return (Object.keys(palette) as K[]).map((id) => ({ id, label: label(id), hex: palette[id] }));
}

function pieces<K extends string>(ids: readonly K[], labels: Record<K, string>): Piece[] {
  return ids.map((id) => ({ id, label: labels[id] }));
}

type Layer = 'hair' | 'shirt' | 'pants' | 'shoes' | 'accessory';

/** Troca o estilo ou a cor de uma camada. Os ids vêm das listas acima, sempre válidos. */
function withPart(a: AvatarAppearance, layer: Layer, part: { style?: string; color?: string }) {
  return { ...a, [layer]: { ...a[layer], ...part } } as AvatarAppearance;
}

function layerTab(
  id: Layer,
  label: string,
  titles: { pieces: string; palette: string },
  items: readonly Piece[],
  colors: readonly Swatch[],
): EditorTab {
  return {
    id,
    label,
    pieces: {
      title: titles.pieces,
      items,
      selected: (a) => a[id].style,
      apply: (a, style) => withPart(a, id, { style }),
    },
    palette: {
      title: titles.palette,
      items: colors,
      selected: (a) => a[id].color,
      apply: (a, color) => withPart(a, id, { color }),
    },
  };
}

const clothSwatches = swatches(CLOTH_COLORS, (id) => CLOTH_COLOR_LABELS[id]);

export const EDITOR_TABS: readonly EditorTab[] = [
  {
    id: 'body',
    label: 'Corpo',
    palette: {
      title: 'Tom de pele',
      items: swatches(SKIN_TONES, (id) => `Tom ${id.replace('skin-', '')}`),
      selected: (a) => a.skin,
      apply: (a, skin) => ({ ...a, skin: skin as SkinToneId }),
    },
  },
  layerTab(
    'hair',
    'Cabelo',
    { pieces: 'Penteado', palette: 'Cor do cabelo' },
    pieces(AVATAR_STYLES.hair, HAIR_STYLE_LABELS),
    swatches(HAIR_COLORS, (id) => HAIR_COLOR_LABELS[id]),
  ),
  layerTab(
    'shirt',
    'Camisa',
    { pieces: 'Modelo de camisa', palette: 'Cor da camisa' },
    pieces(AVATAR_STYLES.shirt, SHIRT_LABELS),
    clothSwatches,
  ),
  layerTab(
    'pants',
    'Calça',
    { pieces: 'Modelo de calça', palette: 'Cor da calça' },
    pieces(AVATAR_STYLES.pants, PANTS_LABELS),
    clothSwatches,
  ),
  layerTab(
    'shoes',
    'Sapatos',
    { pieces: 'Modelo de sapato', palette: 'Cor dos sapatos' },
    pieces(AVATAR_STYLES.shoes, SHOES_LABELS),
    clothSwatches,
  ),
  layerTab(
    'accessory',
    'Acessórios',
    { pieces: 'Acessório', palette: 'Cor do acessório' },
    pieces(AVATAR_STYLES.accessory, ACCESSORY_LABELS),
    clothSwatches,
  ),
];
