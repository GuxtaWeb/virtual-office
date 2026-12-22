import { TILE_HEIGHT, TILE_WIDTH, type Point } from '@vo/shared';
import { createPixels, type Pixels, type Rgb } from './pixels';

/**
 * Rasterizador isométrico de caixas, puro (sem DOM). Toda a arte em pé
 * (paredes e móveis) é um conjunto de caixas alinhadas aos eixos.
 *
 * Espaço local: `x` e `y` em tiles, `z` em pixels para cima. A projeção é a
 * mesma de `tileToScreen` (tile 64×32): `(x − y)·32`, `(x + y)·16 − z`.
 *
 * Cada pixel é amostrado no centro e as faces usam intervalos semiabertos.
 * Com coordenadas múltiplas de 1/32 de tile e `z` inteiro, nenhum centro de
 * pixel cai exatamente numa aresta: faces e caixas vizinhas se encaixam sem
 * buraco nem sobreposição, e as arestas saem na escada 2:1 da pixel art.
 */

const HW = TILE_WIDTH / 2;
const HH = TILE_HEIGHT / 2;

/** Faces que a câmera vê: topo (+z), esquerda (+y, voltada para SW) e direita (+x, voltada para SE). */
export type WorldFace = 'top' | 'left' | 'right';
const FACE_NAMES: readonly WorldFace[] = ['top', 'left', 'right'];

/** Caixa alinhada aos eixos: `x`/`y` em tiles (múltiplos de 1/32), `z` em pixels inteiros. */
export interface Box3 {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
}

/** `false` desliga a face (ex.: lado encostado em outra parede). */
export interface FaceMask {
  top?: boolean;
  left?: boolean;
  right?: boolean;
}

export interface RasterBox extends Box3 {
  faces?: FaceMask;
}

/** Ponto local → pixels de tela, relativos à origem local. */
export function project(x: number, y: number, z: number): Point {
  return { x: (x - y) * HW, y: (x + y) * HH - z };
}

/**
 * Resultado da passada geométrica: em cada pixel, a caixa visível (a mais à
 * frente) e o ponto 3D dela que aparece ali. A cor vem depois, em
 * `shadeFragments`, então o que fica atrás de uma face nunca é pintado.
 */
export interface FragmentBuffer {
  width: number;
  height: number;
  /** Posição de tela (relativa à origem local) do canto superior esquerdo do buffer. */
  offsetX: number;
  offsetY: number;
  /** Índice da caixa visível em cada pixel; −1 = vazio. */
  box: Int32Array;
  /** 0 = topo, 1 = esquerda, 2 = direita. */
  face: Uint8Array;
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
}

interface ScreenRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function screenRect(b: Box3): ScreenRect {
  return {
    minX: (b.x0 - b.y1) * HW,
    maxX: (b.x1 - b.y0) * HW,
    minY: (b.x0 + b.y0) * HH - b.z1,
    maxY: (b.x1 + b.y1) * HH - b.z0,
  };
}

function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/**
 * −1 se `a` vem antes de `b` (está atrás), 1 se depois. A câmera olha de +x,
 * +y e de cima, então qualquer plano que separe as caixas decide a ordem.
 * Caixas que se cruzam desempatam pelo centro.
 */
function compareDepth(a: Box3, b: Box3): number {
  let behind = false;
  let ahead = false;
  if (a.x1 <= b.x0 || a.y1 <= b.y0 || a.z1 <= b.z0) behind = true;
  if (b.x1 <= a.x0 || b.y1 <= a.y0 || b.z1 <= a.z0) ahead = true;
  // Planos separadores com respostas opostas: nenhum raio de visão cruza as duas
  // caixas, então o par não impõe ordem (impor criaria ciclos).
  if (behind && ahead) return 0;
  if (behind) return -1;
  if (ahead) return 1;
  const ka = a.x0 + a.x1 + a.y0 + a.y1 + (a.z0 + a.z1) / HH;
  const kb = b.x0 + b.x1 + b.y0 + b.y1 + (b.z0 + b.z1) / HH;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** Ordem de pintura (de trás para a frente) das caixas, estável em relação à entrada. */
export function paintOrder(boxes: readonly Box3[]): number[] {
  const n = boxes.length;
  const rects = boxes.map(screenRect);
  const next: number[][] = Array.from({ length: n }, () => []);
  const pending = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (!rectsOverlap(rects[i]!, rects[j]!)) continue;
      const rel = compareDepth(boxes[i]!, boxes[j]!);
      if (rel < 0) {
        next[i]!.push(j);
        pending[j]!++;
      } else if (rel > 0) {
        next[j]!.push(i);
        pending[i]!++;
      }
    }
  }
  const order: number[] = [];
  const done = new Uint8Array(n);
  for (;;) {
    let pick = -1;
    for (let i = 0; i < n; i++) {
      if (!done[i] && pending[i] === 0) {
        pick = i;
        break;
      }
    }
    if (pick < 0) break;
    done[pick] = 1;
    order.push(pick);
    for (const j of next[pick]!) pending[j]!--;
  }
  // Ciclo (caixas mal modeladas): o resto entra na ordem de entrada.
  for (let i = 0; i < n; i++) if (!done[i]) order.push(i);
  return order;
}

function range(min: number, max: number, offset: number, size: number): [number, number] {
  return [Math.max(0, Math.floor(min - offset)), Math.min(size, Math.ceil(max - offset))];
}

function write(
  buf: FragmentBuffer,
  i: number,
  box: number,
  face: number,
  x: number,
  y: number,
  z: number,
): void {
  buf.box[i] = box;
  buf.face[i] = face;
  buf.x[i] = x;
  buf.y[i] = y;
  buf.z[i] = z;
}

function rasterTop(buf: FragmentBuffer, bi: number, b: Box3): void {
  if (b.x1 <= b.x0 || b.y1 <= b.y0) return;
  const [r0, r1] = range(
    (b.x0 + b.y0) * HH - b.z1,
    (b.x1 + b.y1) * HH - b.z1,
    buf.offsetY,
    buf.height,
  );
  const [c0, c1] = range((b.x0 - b.y1) * HW, (b.x1 - b.y0) * HW, buf.offsetX, buf.width);
  for (let row = r0; row < r1; row++) {
    const t = (row + 0.5 + buf.offsetY + b.z1) / HH; // x + y
    for (let col = c0; col < c1; col++) {
      const s = (col + 0.5 + buf.offsetX) / HW; // x − y
      const x = (t + s) / 2;
      const y = (t - s) / 2;
      if (x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1) continue;
      write(buf, row * buf.width + col, bi, 0, x, y, b.z1);
    }
  }
}

function rasterLeft(buf: FragmentBuffer, bi: number, b: Box3): void {
  if (b.x1 <= b.x0 || b.z1 <= b.z0) return;
  const [r0, r1] = range(
    (b.x0 + b.y1) * HH - b.z1,
    (b.x1 + b.y1) * HH - b.z0,
    buf.offsetY,
    buf.height,
  );
  const [c0, c1] = range((b.x0 - b.y1) * HW, (b.x1 - b.y1) * HW, buf.offsetX, buf.width);
  for (let col = c0; col < c1; col++) {
    const x = (col + 0.5 + buf.offsetX) / HW + b.y1;
    if (x < b.x0 || x >= b.x1) continue;
    const base = (x + b.y1) * HH;
    for (let row = r0; row < r1; row++) {
      const z = base - (row + 0.5 + buf.offsetY);
      if (z < b.z0 || z >= b.z1) continue;
      write(buf, row * buf.width + col, bi, 1, x, b.y1, z);
    }
  }
}

function rasterRight(buf: FragmentBuffer, bi: number, b: Box3): void {
  if (b.y1 <= b.y0 || b.z1 <= b.z0) return;
  const [r0, r1] = range(
    (b.x1 + b.y0) * HH - b.z1,
    (b.x1 + b.y1) * HH - b.z0,
    buf.offsetY,
    buf.height,
  );
  const [c0, c1] = range((b.x1 - b.y1) * HW, (b.x1 - b.y0) * HW, buf.offsetX, buf.width);
  for (let col = c0; col < c1; col++) {
    const y = b.x1 - (col + 0.5 + buf.offsetX) / HW;
    if (y < b.y0 || y >= b.y1) continue;
    const base = (b.x1 + y) * HH;
    for (let row = r0; row < r1; row++) {
      const z = base - (row + 0.5 + buf.offsetY);
      if (z < b.z0 || z >= b.z1) continue;
      write(buf, row * buf.width + col, bi, 2, b.x1, y, z);
    }
  }
}

/** Passada geométrica: rasteriza as faces visíveis, de trás para a frente. */
export function rasterizeBoxes(boxes: readonly RasterBox[], margin = 1): FragmentBuffer {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    const r = screenRect(b);
    minX = Math.min(minX, r.minX);
    minY = Math.min(minY, r.minY);
    maxX = Math.max(maxX, r.maxX);
    maxY = Math.max(maxY, r.maxY);
  }
  if (boxes.length === 0) minX = minY = maxX = maxY = 0;
  const offsetX = Math.floor(minX) - margin;
  const offsetY = Math.floor(minY) - margin;
  const width = Math.max(0, Math.ceil(maxX) + margin - offsetX);
  const height = Math.max(0, Math.ceil(maxY) + margin - offsetY);
  const size = width * height;
  const buf: FragmentBuffer = {
    width,
    height,
    offsetX,
    offsetY,
    box: new Int32Array(size).fill(-1),
    face: new Uint8Array(size),
    x: new Float32Array(size),
    y: new Float32Array(size),
    z: new Float32Array(size),
  };
  for (const bi of paintOrder(boxes)) {
    const b = boxes[bi]!;
    if (b.faces?.left !== false) rasterLeft(buf, bi, b);
    if (b.faces?.right !== false) rasterRight(buf, bi, b);
    if (b.faces?.top !== false) rasterTop(buf, bi, b);
  }
  return buf;
}

/** Cor de um pixel: `a` de 0 a 255. */
export interface Paint {
  c: Rgb;
  a: number;
}

/** Cor do fragmento visível: caixa, face e o ponto 3D (coordenadas locais). */
export type FragmentShader = (
  box: number,
  face: WorldFace,
  x: number,
  y: number,
  z: number,
) => Paint | null;

/** Passada de cor: um pixel por fragmento visível. */
export function shadeFragments(buf: FragmentBuffer, shader: FragmentShader): Pixels {
  const out = createPixels(buf.width, buf.height);
  const d = out.data;
  for (let i = 0; i < buf.box.length; i++) {
    const box = buf.box[i]!;
    if (box < 0) continue;
    const paint = shader(box, FACE_NAMES[buf.face[i]!]!, buf.x[i]!, buf.y[i]!, buf.z[i]!);
    if (!paint || paint.a <= 0) continue;
    d[i * 4] = paint.c[0];
    d[i * 4 + 1] = paint.c[1];
    d[i * 4 + 2] = paint.c[2];
    d[i * 4 + 3] = Math.min(255, paint.a);
  }
  return out;
}

/**
 * Contorno de 1 px por fora da silhueta (pixel transparente com vizinho
 * pintado). Devolve os índices dos pixels acrescentados.
 */
export function addOutline(p: Pixels, color: Rgb, alpha: number): number[] {
  const { width: w, height: h, data: d } = p;
  const filled = (x: number, y: number) => d[(y * w + x) * 4 + 3]! > 0;
  const added: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled(x, y)) continue;
      if (
        (x > 0 && filled(x - 1, y)) ||
        (x < w - 1 && filled(x + 1, y)) ||
        (y > 0 && filled(x, y - 1)) ||
        (y < h - 1 && filled(x, y + 1))
      ) {
        added.push(y * w + x);
      }
    }
  }
  for (const i of added) {
    d[i * 4] = color[0];
    d[i * 4 + 1] = color[1];
    d[i * 4 + 2] = color[2];
    d[i * 4 + 3] = alpha;
  }
  return added;
}
