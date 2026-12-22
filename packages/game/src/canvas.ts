import type { Pixels } from './pixels';

/** Buffer RGBA → `<canvas>` (só no navegador). */
export function pixelsToCanvas(p: Pixels): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, p.width);
  canvas.height = Math.max(1, p.height);
  if (p.width > 0 && p.height > 0) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');
    ctx.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  }
  return canvas;
}
