import type { Shape } from './draw-list';
import { boundsOf } from './geometry';
import { cssColor } from './palette';

/** Desenha formas num canvas novo (só navegador). Usado para gerar texturas estáticas. */

export interface ShapeCanvas {
  canvas: HTMLCanvasElement;
  /** Posição do canto superior esquerdo do canvas no espaço das formas. */
  offsetX: number;
  offsetY: number;
}

export function drawShapes(shapes: readonly Shape[]): ShapeCanvas {
  const b = boundsOf(shapes.flatMap((s) => s.points));
  const offsetX = Math.floor(b.minX) - 1;
  const offsetY = Math.floor(b.minY) - 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(b.maxX) + 1 - offsetX);
  canvas.height = Math.max(1, Math.ceil(b.maxY) + 1 - offsetY);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não oferece canvas 2D para desenhar o escritório.');
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  for (const s of shapes) {
    if (s.points.length < 3) continue;
    ctx.beginPath();
    s.points.forEach((p, i) => {
      if (i === 0) ctx.moveTo(p.x - offsetX, p.y - offsetY);
      else ctx.lineTo(p.x - offsetX, p.y - offsetY);
    });
    ctx.closePath();
    ctx.globalAlpha = s.alpha ?? 1;
    ctx.fillStyle = cssColor(s.fill);
    ctx.fill();
    if (s.stroke !== undefined) {
      ctx.globalAlpha = s.strokeAlpha ?? 1;
      ctx.strokeStyle = cssColor(s.stroke);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return { canvas, offsetX, offsetY };
}
