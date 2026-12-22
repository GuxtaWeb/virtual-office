import { AVATAR_SHEET } from '@vo/shared';

/**
 * Tela de um frame (32×64) com primitivas de pixel art. Puro (sem DOM).
 * Coordenadas inclusivas.
 */

export type Rgb = readonly [number, number, number];

const FW = AVATAR_SHEET.frameWidth;
const FH = AVATAR_SHEET.frameHeight;

/** Desenho em texto: cada letra é uma cor da legenda; `.` é transparente. */
export type Sprite = readonly string[];
export type Legend = Readonly<Record<string, Rgb>>;

export class FramePainter {
  readonly data = new Uint8ClampedArray(FW * FH * 4);

  px(x: number, y: number, c: Rgb, alpha = 255): void {
    if (x < 0 || y < 0 || x >= FW || y >= FH) return;
    this.data.set([c[0], c[1], c[2], alpha], (y * FW + x) * 4);
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.px(x, y, c);
  }

  /** Desenha um sprite de texto; linhas acima de `minY` são cortadas. */
  sprite(rows: Sprite, x: number, y: number, legend: Legend, minY = 0): void {
    rows.forEach((row, dy) => {
      if (y + dy < minY) return;
      for (let dx = 0; dx < row.length; dx++) {
        const key = row[dx]!;
        if (key === '.') continue;
        const color = legend[key];
        if (!color) throw new Error(`Cor sem legenda no sprite: "${key}"`);
        this.px(x + dx, y + dy, color);
      }
    });
  }

  private alpha(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= FW || y >= FH) return 0;
    return this.data[(y * FW + x) * 4 + 3]!;
  }

  /** Contorno escuro de 1 px em volta da silhueta (vizinhança de 4). */
  outline(c: Rgb): void {
    const marks: Array<[number, number]> = [];
    for (let y = 0; y < FH; y++) {
      for (let x = 0; x < FW; x++) {
        if (this.alpha(x, y) === 255) continue;
        if (
          this.alpha(x - 1, y) === 255 ||
          this.alpha(x + 1, y) === 255 ||
          this.alpha(x, y - 1) === 255 ||
          this.alpha(x, y + 1) === 255
        ) {
          marks.push([x, y]);
        }
      }
    }
    for (const [x, y] of marks) this.px(x, y, c);
  }

  /** Elipse translúcida no chão, só onde ainda não há desenho. `bottom` é a última linha. */
  groundShadow(centerX: number, bottom: number, rx: number, ry: number, c: Rgb, a: number): void {
    const centerY = bottom + 1 - ry;
    for (let y = bottom + 1 - ry * 2; y <= bottom; y++) {
      for (let x = 0; x < FW; x++) {
        const dx = (x + 0.5 - centerX) / rx;
        const dy = (y + 0.5 - centerY) / ry;
        if (dx * dx + dy * dy <= 1 && this.alpha(x, y) === 0) this.px(x, y, c, a);
      }
    }
  }
}
