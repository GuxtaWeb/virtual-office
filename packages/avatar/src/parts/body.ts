import type { FramePainter, Sprite } from '../painter';
import { EYE, WHITE, type Palette } from '../palette';
import { HEAD_X, HEAD_Y, LEG_BOTTOM, TORSO_TOP, WAIST, type Pose, type View } from '../pose';

/** Pele: pernas, tronco (aparece na regata), pescoço, cabeça e rosto. */

const HEAD: Sprite = [
  '....ssssss....',
  '..ssssssssss..',
  '.sllssssssssd.',
  '.slssssssssss.',
  'ssssssssssssss',
  'ssssssssssssss',
  'ssssssssssssss',
  'ssssssssssssss',
  'ssssssssssssss',
  'dsssssssssssss',
  'dsssssssssssss',
  '.dssssssssssd.',
  '..ddssssssdd..',
  '....dddddd....',
];

export function drawBody(p: FramePainter, c: Palette, view: View, pose: Pose): void {
  const u = pose.bob;
  const { base, shade, light } = c.skin;

  p.rect(11, WAIST + u, 15, LEG_BOTTOM - pose.liftL, base);
  p.rect(16, WAIST + u, 20, LEG_BOTTOM - pose.liftR, base);
  p.rect(15, WAIST + u + 3, 15, LEG_BOTTOM - pose.liftL, shade);
  p.rect(11, TORSO_TOP + u, 20, TORSO_TOP + u, base);
  p.rect(10, TORSO_TOP + u + 1, 21, WAIST + u - 1, base);
  p.rect(14, TORSO_TOP + u, 17, TORSO_TOP + u, shade);
  p.sprite(HEAD, HEAD_X, HEAD_Y + u, { s: base, d: shade, l: light });

  if (view === 'back') return;
  const at = (col: number, row: number) => [HEAD_X + col, HEAD_Y + u + row] as const;
  // Orelha, olhos com brilho, bochechas, nariz e boca (rosto virado para a direita).
  p.rect(...at(2, 7), ...at(3, 9), shade);
  p.px(...at(3, 8), base);
  for (const col of [6, 10]) {
    p.rect(...at(col, 7), ...at(col + 1, 8), EYE);
    p.px(...at(col, 7), WHITE);
  }
  p.rect(...at(4, 10), ...at(5, 10), c.blush);
  p.rect(...at(12, 10), ...at(12, 10), c.blush);
  p.px(...at(9, 9), shade);
  p.rect(...at(8, 11), ...at(9, 11), c.skin.line);
}
