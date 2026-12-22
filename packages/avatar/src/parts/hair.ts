import type { HairStyle } from '@vo/shared';
import type { FramePainter, Legend, Sprite } from '../painter';
import { mix, type Palette } from '../palette';
import { HEAD_X, HEAD_Y, type View } from '../pose';

/**
 * Penteados. Cada peça é um sprite de texto posicionado em relação à cabeça:
 * `h` cor do cabelo, `d` sombra, `l` brilho, `b` raspado (mistura com a pele).
 */
interface Piece {
  dx: number;
  dy: number;
  rows: Sprite;
}

const SHORT_FRONT: Piece = {
  dx: -1,
  dy: -2,
  rows: [
    '....hhhhhhhh....',
    '..hhhllllhhhhh..',
    '.hhllhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhdhhhhdh.',
    '.hhhhd..d....dh.',
    '.hhhd.........d.',
    '.hhd............',
    '.hd.............',
  ],
};

const SHORT_BACK: Piece = {
  dx: -1,
  dy: -2,
  rows: [
    '....hhhhhhhh....',
    '..hhhllllhhhhh..',
    '.hhllhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhh.',
    '.dhhhhhhhhhhhhd.',
    '..dhhhhhhhhhhd..',
    '....ddhhhhdd....',
  ],
};

const BUZZ_FRONT: Piece = {
  dx: 0,
  dy: 0,
  rows: [
    '....hhhhhh....',
    '..hhhhhhhhhh..',
    '.hhhhhhhhhhhh.',
    '.hhbbbbbbbbbh.',
    'hhb...........',
    'hb............',
    'hb............',
    '.b............',
  ],
};

const BUZZ_BACK: Piece = {
  dx: 0,
  dy: 0,
  rows: [
    '....hhhhhh....',
    '..hhhhhhhhhh..',
    '.hhhhhhhhhhhh.',
    '.hhhhhhhhhhhh.',
    'hhhhhhhhhhhhhh',
    'hhhhhhhhhhhhhh',
    'hhhhhhhhhhhhhh',
    'hhhhhhhhhhhhhh',
    'bhhhhhhhhhhhhb',
    '.bbhhhhhhhhbb.',
    '...bbbbbbbb...',
  ],
};

const LONG_FRONT: Piece = {
  dx: -2,
  dy: -2,
  rows: [
    '.....hhhhhhhh.....',
    '...hhhllllhhhhh...',
    '..hhllhhhhhhhhhh..',
    '..hhhhhhhhhhhhhh..',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhdhhhhdhhh.',
    '.hhhhhd..d....dhh.',
    '.hhhhd.........hh.',
    '.hhhhd.........hh.',
    '.hhhhd.........hh.',
    '.hhhhd.........hh.',
    '.hhhhd.........hh.',
    '.hhhhd........dhh.',
    'hhhhhd........hhh.',
    'hhhhhd.........hh.',
    'hhhhhhd........hd.',
    'hhhhhhd...........',
    'dhhhhhd...........',
    '.dhhhhd...........',
    '..ddddd...........',
  ],
};

const LONG_BACK: Piece = {
  dx: -2,
  dy: -2,
  rows: [
    '.....hhhhhhhh.....',
    '...hhhllllhhhhh...',
    '..hhllhhhhhhhhhh..',
    '..hhhhhhhhhhhhhh..',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhhhhhhhhhhh.',
    '.hhhhhhdhhhhhhhhh.',
    '.hhhhhhdhhhhhhhhh.',
    '.hhhhhhdhhhhdhhhh.',
    '.hhhhhhdhhhhdhhhh.',
    '.hhhhhhhhhhhdhhhh.',
    '.dhhhhhhhhhhhhhhd.',
    '..dhhhhhhhhhhhhd..',
    '...dddhhhhhhddd...',
  ],
};

const CURLY_FRONT: Piece = {
  dx: -2,
  dy: -4,
  rows: [
    '.....hh..hh.......',
    '...hhllhhllhhh....',
    '..hlhhhhhhhhhllh..',
    '.hhhhhhhdhhhhhhhh.',
    'hhhhdhhhhhhhdhhhhh',
    'hhhhhhhhhhhhhhhhhh',
    '.hhhhhhhdhhhhhdhh.',
    'hhhhdhhh...hh...hh',
    'hhhhhh.........hhh',
    '.hhhh...........h.',
    'hhhhd...........hh',
    'hhhhh...........h.',
    '.hhhd.............',
    'hhhh..............',
    '.hh...............',
  ],
};

const CURLY_BACK: Piece = {
  dx: -2,
  dy: -4,
  rows: [
    '.....hh..hh..hh...',
    '...hhllhhllhhllh..',
    '..hlhhhhhhhhhhhh..',
    '.hhhhhhhdhhhhhhhh.',
    'hhhhdhhhhhhhdhhhhh',
    'hhhhhhhhhhhhhhhhhh',
    '.hhhhhhhdhhhhhdhh.',
    'hhhhdhhhhhhhhhhhhh',
    'hhhhhhhhhhhdhhhhhh',
    '.hhhhhdhhhhhhhhhh.',
    'hhhhhhhhhhhhhhdhhh',
    'hhhdhhhhhdhhhhhhhh',
    '.hhhhhhhhhhhhhhhh.',
    '..hhhdhhhhhhdhhh..',
    '....hh..hh..hh....',
  ],
};

const SPIKY_FRONT: Piece = {
  dx: -2,
  dy: -6,
  rows: [
    '..........h.......',
    '.....h...hh..h....',
    '..h..hh.hhh.hh....',
    '..hh.hhhhhhhhh.h..',
    '...hhhlhhhlhhhhh..',
    '.hhhhllhhllhhhhh..',
    '..hhllhhhhhhhhhhh.',
    '..hhhhhhhhhhhhhh..',
    '.hhhhhhhhhhhhhhh..',
    '..hhhhhhdhhhhhdh..',
    '.hhhhdh..hd...hhh.',
    '..hhd..........h..',
    '..hhd.............',
    '...d..............',
  ],
};

const SPIKY_BACK: Piece = {
  dx: -2,
  dy: -6,
  rows: [
    '..........h.......',
    '.....h...hh..h....',
    '..h..hh.hhh.hh....',
    '..hh.hhhhhhhhh.h..',
    '...hhhlhhhlhhhhh..',
    '.hhhhllhhllhhhhh..',
    '..hhllhhhhhhhhhhh.',
    '..hhhhhhhhhhhhhh..',
    '.hhhhhhhhhhhhhhhh.',
    '..hhhhhhhhhhhhhh..',
    '.hhhhhhhhhhhhhhhh.',
    '..hhhhhhhhhhhhhh..',
    '..dhhhhhhhhhhhhd..',
    '...dhhhhhhhhhhd...',
    '.....d..dd..d.....',
  ],
};

const BUN_TOP: Piece = {
  dx: 3,
  dy: -6,
  rows: ['..hhhh..', '.hllhhh.', 'hhlhhhhd', 'hhhhhhhd', '.ddhhdd.'],
};

/** Coque baixo, usado quando o boné ocupa o topo da cabeça. */
const LOW_BUN_FRONT: Piece = { dx: -4, dy: 6, rows: ['.hhh.', 'hlhhd', 'hhhhd', '.ddd.'] };
const LOW_BUN_BACK: Piece = {
  dx: 4,
  dy: 8,
  rows: ['.dddd.', 'dhllhd', 'dhhhhd', 'dhhhhd', '.dddd.'],
};

const TAIL_FRONT: Piece = {
  dx: -4,
  dy: 3,
  rows: [
    '...dd',
    '..hhd',
    '.hlhh',
    'hhhh.',
    'hhh..',
    'hhh..',
    'hhh..',
    'hhhd.',
    '.hhd.',
    '.hh..',
    '..h..',
  ],
};

const TAIL_BACK: Piece = {
  dx: 4,
  dy: 8,
  rows: [
    '.dddd.',
    '.dhhd.',
    'dhlhhd',
    'dhlhhd',
    'dhhhhd',
    'dhhhhd',
    'dhhhhd',
    'dhhhhd',
    '.dhhd.',
    '.dhhd.',
    '.dhd..',
    '..d...',
  ],
};

/** Peças de um penteado, na ordem de desenho. */
function piecesOf(style: HairStyle, view: View, capped: boolean): readonly Piece[] {
  const front = view === 'front';
  const short = front ? SHORT_FRONT : SHORT_BACK;
  switch (style) {
    case 'none':
      return [];
    case 'short':
      return [short];
    case 'buzz':
      return [front ? BUZZ_FRONT : BUZZ_BACK];
    case 'long':
      return [front ? LONG_FRONT : LONG_BACK];
    case 'curly':
      return [front ? CURLY_FRONT : CURLY_BACK];
    case 'spiky':
      return [front ? SPIKY_FRONT : SPIKY_BACK];
    case 'bun':
      if (capped) return [short, front ? LOW_BUN_FRONT : LOW_BUN_BACK];
      return [short, BUN_TOP];
    case 'ponytail':
      return front ? [TAIL_FRONT, short] : [short, TAIL_BACK];
    default:
      return assertNever(style);
  }
}

export function drawHair(
  p: FramePainter,
  style: HairStyle,
  c: Palette,
  view: View,
  bob: number,
  capped: boolean,
): void {
  const { base, shade, light } = c.hair;
  const legend: Legend = { h: base, d: shade, l: light, b: mix(c.skin.base, base, 0.55) };
  // Com boné, nada de cabelo aparece acima da aba.
  const minY = capped ? HEAD_Y + bob + 3 : 0;
  for (const piece of piecesOf(style, view, capped)) {
    p.sprite(piece.rows, HEAD_X + piece.dx, HEAD_Y + bob + piece.dy, legend, minY);
  }
}

function assertNever(value: never): never {
  throw new Error(`Estilo de avatar desconhecido: ${String(value)}`);
}
