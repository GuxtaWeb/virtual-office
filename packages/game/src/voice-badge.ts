import { blendPixel, createPixels, hexRgb, type Pixels } from './pixels';
import type { PlayerVoice } from './types';

/** Selos de voz ao lado do nome. `on` não tem selo. */
export const VOICE_BADGES = ['muted', 'speaking'] as const satisfies readonly PlayerVoice[];
export type VoiceBadge = (typeof VOICE_BADGES)[number];

/** Da altura da etiqueta do nome. */
export const VOICE_BADGE_SIZE = { width: 17, height: 17 } as const;

const ART: Record<VoiceBadge, readonly string[]> = {
  // Microfone riscado.
  muted: [
    '/....##.....',
    '//..####....',
    ' //.####....',
    '. //####....',
    '.. //###.#..',
    '..# //##.#..',
    '..#. //#.#..',
    '..##. // #..',
    '...### // ..',
    '.....## // .',
    '.....##. // ',
    '...######.//',
  ],
  // Barras de som.
  speaking: [
    '............',
    '.....##.....',
    '.....##.....',
    '.....##..##.',
    '.##..##..##.',
    '.##..##..##.',
    '.##..##..##.',
    '.##..##..##.',
    '.....##..##.',
    '.....##.....',
    '.....##.....',
    '............',
  ],
};

const COLORS: Record<VoiceBadge, { background: number; ink: number; slash: number }> = {
  muted: { background: 0x0c0f1e, ink: 0xa9b1d6, slash: 0xff7a86 },
  speaking: { background: 0x158f81, ink: 0xffffff, slash: 0xffffff },
};

export function renderVoiceBadge(kind: VoiceBadge): Pixels {
  const { width, height } = VOICE_BADGE_SIZE;
  const out = createPixels(width, height);
  const background = hexRgb(COLORS[kind].background);
  const corner = (x: number, y: number) =>
    (x === 0 || x === width - 1) && (y === 0 || y === height - 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (!corner(x, y)) blendPixel(out, x, y, background, 230);
  }
  const ink = hexRgb(COLORS[kind].ink);
  const slash = hexRgb(COLORS[kind].slash);
  ART[kind].forEach((row, y) => {
    [...row].forEach((pixel, x) => {
      if (pixel === '#') blendPixel(out, x + 2, y + 2, ink);
      if (pixel === '/') blendPixel(out, x + 2, y + 2, slash);
    });
  });
  return out;
}
