import {
  addOutline,
  rasterizeBoxes,
  shadeFragments,
  type Box3,
  type Paint,
  type RasterBox,
  type WorldFace,
} from './iso-raster';
import { createPixels, shade, tint, type Pixels, type Rgb } from './pixels';

/**
 * Modelos de caixas (paredes e móveis) e a sua arte já fatiada por tile.
 *
 * Espaço do modelo: `u` ao longo da largura e `v` ao longo da profundidade da
 * rotação 0, em tiles, com a origem no canto de trás da área ocupada; `z` em
 * pixels. A frente de um modelo é a face +v. Cada rotação gira 90° e leva a
 * frente de SW (r0) para SE (r1), NE (r2) e NW (r3), sempre no mesmo sentido
 * na tela. As rotações 1 e 3 trocam largura e altura, como `furnitureSize`.
 */

export type Rotation = 0 | 1 | 2 | 3;

/** Face de uma caixa no espaço do modelo. */
export type ModelFace = 'top' | '+u' | '-u' | '+v' | '-v';

/** Cor pintada num ponto da caixa; `glow` ignora a luz da face (tela acesa, lâmpada). */
export interface ModelPaint extends Paint {
  glow?: boolean;
}

/** Ponto visível de uma caixa, em coordenadas do modelo. */
export interface ModelFragment {
  face: ModelFace;
  u: number;
  v: number;
  z: number;
}

export interface ModelBox {
  u0: number;
  v0: number;
  z0: number;
  u1: number;
  v1: number;
  z1: number;
  color: Rgb;
  /** Opacidade da caixa inteira, de 0 a 255 (vidro). Padrão: 255. */
  alpha?: number;
  /** Detalhe pintado na caixa; `null` usa `color`. A luz da face é aplicada depois. */
  paint?: (f: ModelFragment) => ModelPaint | null;
  /** Encosto ou braço de assento: vai para a camada da frente quando fica entre quem senta e a câmera. */
  front?: boolean;
  /** Sem luz por face (tela acesa, lâmpada). */
  emissive?: boolean;
  /** Faces que não são desenhadas (no espaço do modelo). */
  hide?: readonly ModelFace[];
  /** Sem o realce de 1 px nas bordas da frente do topo. */
  flat?: boolean;
}

export interface Model {
  /** Tamanho em tiles na rotação 0. */
  w: number;
  h: number;
  boxes: ModelBox[];
  /** Cor do contorno de 1 px por fora da silhueta; ausente = sem contorno. */
  outline?: Rgb | null;
  /** Opacidade do contorno. Padrão: 190. */
  outlineAlpha?: number;
}

/** Recorte da arte que pertence a um tile da área (e à camada de trás ou da frente). */
export interface ArtSlice {
  /** Tile do recorte, relativo ao canto da área já girada. */
  dx: number;
  dy: number;
  front: boolean;
  pixels: Pixels;
  /** Canto superior esquerdo do recorte, em pixels de tela relativos à origem local. */
  offsetX: number;
  offsetY: number;
}

export interface RenderedArt {
  /** Área ocupada depois da rotação. */
  w: number;
  h: number;
  /** A arte inteira (útil em testes e para peças planas, como tapetes). */
  pixels: Pixels;
  offsetX: number;
  offsetY: number;
  slices: ArtSlice[];
}

export function rotatedSize(w: number, h: number, r: Rotation): { w: number; h: number } {
  return r % 2 === 1 ? { w: h, h: w } : { w, h };
}

/** Modelo (u, v) → área girada (x, y). `w0`, `h0`: tamanho na rotação 0. */
export function modelToWorld(
  u: number,
  v: number,
  r: Rotation,
  w0: number,
  h0: number,
): [number, number] {
  switch (r) {
    case 0:
      return [u, v];
    case 1:
      return [v, w0 - u];
    case 2:
      return [w0 - u, h0 - v];
    case 3:
      return [h0 - v, u];
  }
}

/** Inverso de `modelToWorld`. */
export function worldToModel(
  x: number,
  y: number,
  r: Rotation,
  w0: number,
  h0: number,
): [number, number] {
  switch (r) {
    case 0:
      return [x, y];
    case 1:
      return [w0 - y, x];
    case 2:
      return [w0 - x, h0 - y];
    case 3:
      return [y, h0 - x];
  }
}

const SIDE_FACES: Record<Rotation, { right: ModelFace; left: ModelFace }> = {
  0: { right: '+u', left: '+v' },
  1: { right: '+v', left: '-u' },
  2: { right: '-u', left: '-v' },
  3: { right: '-v', left: '+u' },
};

/** Que face do modelo aparece numa face do mundo, na rotação `r`. */
export function worldFaceToModel(face: WorldFace, r: Rotation): ModelFace {
  if (face === 'top') return 'top';
  return SIDE_FACES[r][face];
}

const LIGHT: Record<WorldFace, (c: Rgb) => Rgb> = {
  top: (c) => tint(c, 0.06),
  left: (c) => shade(c, 0.76),
  right: (c) => shade(c, 0.9),
};

const EDGE = 1 / 32;

/** Caixa do modelo já girada para a área do mundo. */
function toWorldBox(b: ModelBox, r: Rotation, w0: number, h0: number): RasterBox {
  const [ax, ay] = modelToWorld(b.u0, b.v0, r, w0, h0);
  const [bx, by] = modelToWorld(b.u1, b.v1, r, w0, h0);
  const hidden = new Set(b.hide ?? []);
  const faces = {
    top: !hidden.has('top'),
    left: !hidden.has(SIDE_FACES[r].left),
    right: !hidden.has(SIDE_FACES[r].right),
  };
  return {
    x0: Math.min(ax, bx),
    x1: Math.max(ax, bx),
    y0: Math.min(ay, by),
    y1: Math.max(ay, by),
    z0: b.z0,
    z1: b.z1,
    faces,
  };
}

/** A parte da caixa dentro do tile (dx, dy) fica na metade da frente (mais perto da câmera)? */
function isForward(b: Box3, dx: number, dy: number): boolean {
  const cx = (Math.max(b.x0, dx) + Math.min(b.x1, dx + 1)) / 2 - dx;
  const cy = (Math.max(b.y0, dy) + Math.min(b.y1, dy + 1)) / 2 - dy;
  return cx + cy > 1 + 1e-9;
}

/** Desenha um modelo numa rotação e fatia a arte por tile da área ocupada. */
export function renderModel(model: Model, rotation: Rotation): RenderedArt {
  const { w, h } = rotatedSize(model.w, model.h, rotation);
  const worldBoxes = model.boxes.map((b) => toWorldBox(b, rotation, model.w, model.h));
  const buf = rasterizeBoxes(worldBoxes, model.outline ? 1 : 0);

  const pixels = shadeFragments(buf, (bi, face, x, y, z) => {
    const box = model.boxes[bi]!;
    const wb = worldBoxes[bi]!;
    const [u, v] = worldToModel(x, y, rotation, model.w, model.h);
    const painted = box.paint?.({ face: worldFaceToModel(face, rotation), u, v, z }) ?? null;
    let c = painted?.c ?? box.color;
    const a = Math.round(((painted?.a ?? 255) * (box.alpha ?? 255)) / 255);
    if (!box.emissive && !painted?.glow) {
      c = LIGHT[face](c);
      const wide = wb.x1 - wb.x0 >= 4 * EDGE && wb.y1 - wb.y0 >= 4 * EDGE;
      if (face === 'top' && wide && !box.flat && (wb.x1 - x <= EDGE || wb.y1 - y <= EDGE)) {
        c = tint(c, 0.2);
      }
    }
    return { c, a };
  });

  // Dono de cada pixel: tile da área (pelo ponto 3D) e camada.
  const owner = new Int32Array(buf.box.length).fill(-1);
  const forwardCache = new Map<number, boolean>();
  for (let i = 0; i < buf.box.length; i++) {
    const bi = buf.box[i]!;
    if (bi < 0 || pixels.data[i * 4 + 3] === 0) continue;
    const dx = Math.min(w - 1, Math.max(0, Math.floor(buf.x[i]!)));
    const dy = Math.min(h - 1, Math.max(0, Math.floor(buf.y[i]!)));
    let front = false;
    if (model.boxes[bi]!.front) {
      const key = (bi * h + dy) * w + dx;
      let f = forwardCache.get(key);
      if (f === undefined) {
        f = isForward(worldBoxes[bi]!, dx, dy);
        forwardCache.set(key, f);
      }
      front = f;
    }
    owner[i] = ((dy * w + dx) << 1) | (front ? 1 : 0);
  }

  if (model.outline) {
    const added = addOutline(pixels, model.outline, model.outlineAlpha ?? 190);
    const bw = pixels.width;
    for (const i of added) {
      const x = i % bw;
      const y = Math.floor(i / bw);
      const candidates = [i - 1, i + 1, i - bw, i + bw];
      let best = -1;
      for (const n of candidates) {
        if (n < 0 || n >= owner.length) continue;
        if ((n === i - 1 && x === 0) || (n === i + 1 && x === bw - 1)) continue;
        if (y === 0 && n === i - bw) continue;
        const o = owner[n]!;
        // Contorno herda o dono de trás (camada 0) quando houver, para não sobrar na frente.
        if (o >= 0 && (best < 0 || (best & 1) === 1)) best = o;
      }
      owner[i] = best;
    }
  }

  // Um recorte por dono, no menor retângulo que o contém.
  const bounds = new Map<number, { minX: number; minY: number; maxX: number; maxY: number }>();
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i]!;
    if (o < 0) continue;
    const x = i % buf.width;
    const y = Math.floor(i / buf.width);
    const b = bounds.get(o);
    if (!b) bounds.set(o, { minX: x, minY: y, maxX: x, maxY: y });
    else {
      b.minX = Math.min(b.minX, x);
      b.minY = Math.min(b.minY, y);
      b.maxX = Math.max(b.maxX, x);
      b.maxY = Math.max(b.maxY, y);
    }
  }
  const slices: ArtSlice[] = [];
  for (const o of [...bounds.keys()].sort((a, b) => a - b)) {
    const b = bounds.get(o)!;
    const sw = b.maxX - b.minX + 1;
    const sh = b.maxY - b.minY + 1;
    const out = createPixels(sw, sh);
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        const i = y * buf.width + x;
        if (owner[i] !== o) continue;
        const di = ((y - b.minY) * sw + (x - b.minX)) * 4;
        out.data.set(pixels.data.subarray(i * 4, i * 4 + 4), di);
      }
    }
    const tile = o >> 1;
    slices.push({
      dx: tile % w,
      dy: Math.floor(tile / w),
      front: (o & 1) === 1,
      pixels: out,
      offsetX: buf.offsetX + b.minX,
      offsetY: buf.offsetY + b.minY,
    });
  }

  return { w, h, pixels, offsetX: buf.offsetX, offsetY: buf.offsetY, slices };
}
