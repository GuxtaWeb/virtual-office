import type { PantsStyle, ShoesStyle } from '@vo/shared';
import type { FramePainter } from '../painter';
import { WHITE, type Palette } from '../palette';
import { LEG_BOTTOM, SOLE, WAIST, type Pose, type View } from '../pose';

/** Calça e sapatos. */

function legs(pose: Pose) {
  return [
    { x0: 11, x1: 15, footX0: 10, footX1: 15, outer: 11, lift: pose.liftL },
    { x0: 16, x1: 20, footX0: 16, footX1: 21, outer: 20, lift: pose.liftR },
  ] as const;
}

export function drawPants(
  p: FramePainter,
  style: PantsStyle,
  c: Palette,
  view: View,
  pose: Pose,
): void {
  const { base, shade, light, line } = c.pants;
  const top = WAIST + pose.bob;

  if (style === 'skirt') {
    p.rect(11, top, 20, top + 1, base);
    p.rect(10, top + 2, 21, top + 3, base);
    p.rect(9, top + 4, 22, top + 7, base);
    p.rect(11, top, 20, top, line);
    for (const x of [12, 16, 19]) p.rect(x, top + 3, x, top + 7, shade);
    p.rect(10, top + 4, 10, top + 6, light);
    p.rect(9, top + 7, 22, top + 7, line);
    return;
  }

  p.rect(11, top, 20, top + 2, base);
  for (const leg of legs(pose)) {
    const bottom = style === 'shorts' ? top + 6 : LEG_BOTTOM - leg.lift;
    p.rect(leg.x0, top + 2, leg.x1, bottom, base);
    switch (style) {
      case 'jeans':
        p.rect(leg.outer, top + 3, leg.outer, bottom, shade);
        break;
      case 'chinos':
        // Vinco no meio da perna.
        p.rect(leg.x0 + 2, top + 3, leg.x0 + 2, bottom, light);
        break;
      case 'shorts':
        p.rect(leg.x0, bottom, leg.x1, bottom, line);
        break;
      case 'joggers':
        p.rect(leg.outer, top + 1, leg.outer, bottom - 2, light);
        p.rect(leg.x0, bottom - 1, leg.x1, bottom, line);
        break;
      default:
        assertNever(style);
    }
  }
  // Divisão entre as pernas.
  const innerBottom = style === 'shorts' ? top + 6 : LEG_BOTTOM - pose.liftL;
  p.rect(15, top + 4, 15, innerBottom, line);

  if (style === 'chinos') {
    p.rect(11, top, 20, top, line);
    if (view === 'front') p.rect(16, top, 17, top, WHITE);
  } else if (style === 'jeans') {
    if (view === 'front') {
      p.rect(11, top + 1, 13, top + 1, light);
      p.rect(18, top + 1, 20, top + 1, light);
      p.rect(16, top, 16, top + 3, line);
    } else {
      for (const x of [12, 17]) {
        p.rect(x, top + 1, x + 2, top + 3, light);
        p.rect(x, top + 1, x + 2, top + 2, base);
      }
    }
  } else {
    p.rect(11, top, 20, top, shade);
  }
}

export function drawShoes(
  p: FramePainter,
  style: ShoesStyle,
  c: Palette,
  view: View,
  pose: Pose,
): void {
  const { base, shade, light, line } = c.shoes;
  for (const f of legs(pose)) {
    const b = SOLE - f.lift;
    switch (style) {
      case 'sneakers':
        p.rect(f.footX0, b - 3, f.footX1, b - 1, base);
        p.rect(f.footX0, b, f.footX1, b, c.sole);
        if (view === 'front') p.rect(f.x0 + 1, b - 3, f.x0 + 2, b - 3, c.sole);
        else p.rect(f.x0 + 2, b - 3, f.x0 + 2, b - 1, light);
        p.rect(f.footX1, b - 3, f.footX1, b - 1, line);
        break;
      case 'boots':
        p.rect(f.x0, b - 7, f.x1, b - 4, base);
        p.rect(f.x0, b - 7, f.x1, b - 7, line);
        p.rect(f.footX0, b - 3, f.footX1, b - 3, shade);
        p.rect(f.x1, b - 6, f.x1, b - 4, shade);
        p.rect(f.footX0, b - 3, f.footX1, b - 1, base);
        p.rect(f.footX0, b, f.footX1, b, line);
        p.rect(f.footX1, b - 3, f.footX1, b - 1, line);
        break;
      case 'loafers':
        // Tornozelo à mostra entre a calça e o sapato.
        p.rect(f.x0, b - 3, f.x1, b - 3, c.skin.base);
        p.rect(f.footX0, b - 2, f.footX1, b - 1, base);
        p.rect(f.footX0, b, f.footX1, b, line);
        p.rect(f.x0 + 1, b - 2, f.x0 + 3, b - 2, light);
        break;
      case 'sandals':
        p.rect(f.footX0, b - 3, f.footX1, b - 1, c.skin.base);
        p.rect(f.footX0, b - 3, f.footX1, b - 3, base);
        p.rect(f.x0 + 2, b - 2, f.x0 + 2, b - 1, base);
        p.rect(f.footX0, b, f.footX1, b, shade);
        break;
      default:
        assertNever(style);
    }
  }
}

function assertNever(value: never): never {
  throw new Error(`Estilo de avatar desconhecido: ${String(value)}`);
}
