import type { AccessoryStyle } from '@vo/shared';
import type { FramePainter, Sprite } from '../painter';
import { EYE, LENS, LIGHT_GRAY, type Palette } from '../palette';
import { HEAD_X, HEAD_Y, type View } from '../pose';

/** Acessórios: `a` cor escolhida, `s` sombra, `l` brilho. */

const CAP_FRONT: Sprite = [
  '....aaaaaaaa......',
  '..aaallaaaaaaa....',
  '.aallaaaaaaaaaa...',
  '.aaaaaaaaaaaaaa...',
  '.aaaaaaaaaaaaaa...',
  '.sssssssaaaaaaaaa.',
  '........sssssssss.',
];

const CAP_BACK: Sprite = [
  '....aaaaaaaa....',
  '..aaallaaaaaaa..',
  '.aallaaaaaaaaaa.',
  '.aaaaaaaaaaaaaa.',
  '.aaaaaassssaaaa.',
  '.ssssss....ssss.',
];

const HEADPHONES_BAND: Sprite = ['...ssssssss...', '.sslllllllsss.', '.ss........ss.'];

const EAR_CUP: Sprite = ['.aa', 'aal', 'aaa', 'aaa', 'aas', '.ss'];

export function drawAccessory(
  p: FramePainter,
  style: AccessoryStyle,
  c: Palette,
  view: View,
  bob: number,
): void {
  const { base, shade, light } = c.accessory;
  const legend = { a: base, s: shade, l: light };
  const front = view === 'front';
  const x = HEAD_X;
  const y = HEAD_Y + bob;
  const rect = (col0: number, row0: number, col1: number, row1: number, color = base) =>
    p.rect(x + col0, y + row0, x + col1, y + row1, color);

  switch (style) {
    case 'none':
      return;
    case 'glasses':
      if (!front) {
        // De costas só aparecem as hastes atrás das orelhas.
        rect(0, 7, 0, 8);
        rect(13, 7, 13, 8);
        return;
      }
      // Aros sem os cantos, para os olhos não se fundirem com uma armação escura.
      for (const col of [5, 9]) {
        rect(col + 1, 6, col + 2, 6);
        rect(col + 1, 9, col + 2, 9);
        rect(col, 7, col, 8);
        rect(col + 3, 7, col + 3, 8);
        // Vidro claro com a pupila: separa os óculos comuns dos escuros.
        rect(col + 1, 7, col + 1, 8, LIGHT_GRAY);
        rect(col + 2, 7, col + 2, 8, EYE);
      }
      rect(3, 7, 4, 7);
      return;
    case 'sunglasses':
      if (!front) {
        rect(-1, 7, 0, 8);
        rect(13, 7, 14, 8);
        return;
      }
      rect(5, 6, 13, 6);
      for (const col of [5, 10]) {
        rect(col, 7, col + 3, 9, LENS);
        p.px(x + col + 1, y + 7, LIGHT_GRAY);
      }
      rect(9, 7, 9, 7);
      rect(3, 7, 4, 7);
      return;
    case 'cap':
      p.sprite(front ? CAP_FRONT : CAP_BACK, x - 1, y - 2, legend);
      return;
    case 'headphones':
      p.sprite(HEADPHONES_BAND, x, y - 2, legend);
      p.sprite(EAR_CUP, x - 1, y + 6, legend);
      // De frente, o fone de trás quase não aparece: o rosto está virado para a direita.
      if (front) rect(13, 7, 14, 10, shade);
      else p.sprite(EAR_CUP, x + 12, y + 6, legend);
      return;
    default:
      assertNever(style);
  }
}

function assertNever(value: never): never {
  throw new Error(`Estilo de avatar desconhecido: ${String(value)}`);
}
