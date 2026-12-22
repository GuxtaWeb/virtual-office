import type { ShirtStyle } from '@vo/shared';
import type { FramePainter } from '../painter';
import { WHITE, luminance, mix, OUTLINE, type Palette, type Ramp } from '../palette';
import { TORSO_TOP, type Pose, type View } from '../pose';

/** Camisa e braços (os braços vêm aqui para a manga e a mão ficarem por cima da calça). */

/** Braços de 3 px: pele, e por cima a manga até a linha `sleeveEnd` (relativa ao ombro). */
function drawArms(p: FramePainter, c: Palette, pose: Pose, sleeveEnd: number): void {
  const arms = [
    { outer: 7, inner: 9, swing: pose.armL },
    { outer: 24, inner: 22, swing: pose.armR },
  ];
  for (const { outer, inner, swing } of arms) {
    const top = TORSO_TOP + 1 + pose.bob + swing;
    const x0 = Math.min(outer, inner);
    const paint = (ramp: Ramp, lastRow: number) => {
      p.rect(x0, top, x0 + 2, top + lastRow, ramp.base);
      p.rect(inner, top + 1, inner, top + lastRow, ramp.line);
      // Ombro arredondado: o canto de fora fica vazio (vira contorno).
      p.px(outer, top, ramp.base, 0);
    };
    paint(c.skin, 12);
    if (sleeveEnd > 0) paint(c.shirt, sleeveEnd);
  }
}

const SHORT_SLEEVE = 4;
const LONG_SLEEVE = 9;

export function drawShirt(
  p: FramePainter,
  style: ShirtStyle,
  c: Palette,
  view: View,
  pose: Pose,
): void {
  const { base, shade, light, line } = c.shirt;
  const skin = c.skin.base;
  const top = TORSO_TOP + pose.bob;
  const bottom = top + 12;
  const front = view === 'front';

  const torso = (x0: number, x1: number) => {
    p.rect(x0 + 1, top, x1 - 1, top, base);
    p.rect(x0, top + 1, x1, bottom, base);
    p.rect(x1 - 1, top + 2, x1, bottom, shade);
    p.rect(x0, bottom, x1, bottom, shade);
  };
  /** Faixa canelada (gola, punho ou barra). */
  const ribs = (x0: number, x1: number, y0: number, y1: number) => {
    for (let x = x0; x <= x1; x++) p.rect(x, y0, x, y1, x % 2 === 0 ? shade : line);
  };

  if (style === 'tank') {
    torso(11, 20);
    if (front) {
      p.rect(13, top, 18, top + 1, skin);
      p.rect(14, top + 2, 17, top + 2, skin);
    } else {
      p.rect(13, top, 18, top, skin);
      p.rect(14, top + 1, 17, top + 3, skin);
    }
    drawArms(p, c, pose, 0);
    return;
  }

  torso(10, 21);
  const long = style !== 'tshirt' && style !== 'polo' && style !== 'stripes';
  drawArms(p, c, pose, long ? LONG_SLEEVE : SHORT_SLEEVE);
  const arms = [
    { x: 7, y: TORSO_TOP + 1 + pose.bob + pose.armL },
    { x: 22, y: TORSO_TOP + 1 + pose.bob + pose.armR },
  ];
  const cuffs = () => {
    for (const a of arms) ribs(a.x, a.x + 2, a.y + LONG_SLEEVE - 1, a.y + LONG_SLEEVE);
  };

  switch (style) {
    case 'tshirt':
      if (front) {
        p.rect(14, top, 17, top, skin);
        p.rect(14, top + 1, 17, top + 1, line);
      } else {
        p.rect(14, top, 17, top, line);
      }
      for (const a of arms) p.rect(a.x, a.y + SHORT_SLEEVE, a.x + 2, a.y + SHORT_SLEEVE, shade);
      return;
    case 'longsleeve':
      p.rect(14, top, 17, top, front ? skin : line);
      if (front) p.rect(13, top + 1, 18, top + 1, light);
      for (const a of arms) p.rect(a.x, a.y + LONG_SLEEVE, a.x + 2, a.y + LONG_SLEEVE, light);
      return;
    case 'stripes': {
      const stripe = luminance(base) > 0.5 ? mix(base, OUTLINE, 0.35) : mix(base, WHITE, 0.55);
      for (let y = top + 3; y < bottom; y += 3) p.rect(10, y, 21, y, stripe);
      for (const a of arms) p.rect(a.x, a.y + 2, a.x + 2, a.y + 2, stripe);
      p.rect(14, top, 17, top, front ? skin : stripe);
      return;
    }
    case 'polo':
      if (front) {
        p.rect(12, top, 19, top, light);
        p.rect(13, top + 1, 14, top + 2, light);
        p.rect(17, top + 1, 18, top + 2, light);
        p.rect(15, top, 16, top, skin);
        p.rect(15, top + 1, 16, top + 5, line);
        p.px(15, top + 3, WHITE);
      } else {
        p.rect(12, top, 19, top + 1, light);
        p.rect(12, top + 2, 19, top + 2, line);
      }
      for (const a of arms) p.rect(a.x, a.y + SHORT_SLEEVE, a.x + 2, a.y + SHORT_SLEEVE, light);
      return;
    case 'sweater':
      ribs(10, 21, bottom - 1, bottom);
      cuffs();
      ribs(12, 19, top, front ? top : top + 1);
      if (front) p.rect(14, top, 17, top, skin);
      // Faixa em ziguezague no peito.
      for (let x = 10; x <= 21; x++) p.px(x, top + 4 + (x % 2), light);
      return;
    case 'hoodie':
      cuffs();
      p.rect(10, bottom, 21, bottom, line);
      if (front) {
        p.rect(12, top, 19, top + 1, shade);
        p.rect(14, top, 17, top, skin);
        p.rect(13, top + 2, 13, top + 5, WHITE);
        p.rect(18, top + 2, 18, top + 5, WHITE);
        p.rect(12, top + 8, 19, top + 8, line);
        p.rect(11, top + 9, 11, top + 11, line);
        p.rect(20, top + 9, 20, top + 11, line);
      } else {
        p.rect(11, top, 20, top + 4, shade);
        p.rect(12, top + 5, 19, top + 6, shade);
        p.rect(14, top + 7, 17, top + 7, line);
        p.rect(13, top + 1, 18, top + 1, line);
      }
      return;
    case 'blazer':
      if (front) {
        p.rect(14, top, 17, top + 3, WHITE);
        p.rect(15, top + 4, 16, top + 5, WHITE);
        p.rect(13, top, 13, top + 3, light);
        p.rect(18, top, 18, top + 3, light);
        p.rect(14, top + 4, 14, top + 5, line);
        p.rect(17, top + 4, 17, top + 5, line);
        p.rect(15, top + 6, 15, bottom, line);
        p.px(16, top + 7, light);
        p.px(16, top + 10, light);
        p.rect(18, top + 8, 19, top + 8, line);
      } else {
        p.rect(12, top, 19, top, light);
        p.rect(13, top + 1, 18, top + 1, line);
        p.rect(15, top + 6, 15, bottom, line);
      }
      return;
    default:
      assertNever(style);
  }
}

function assertNever(value: never): never {
  throw new Error(`Estilo de avatar desconhecido: ${String(value)}`);
}
