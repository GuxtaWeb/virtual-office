import {
  AVATAR_SHEET,
  AVATAR_SHEET_HEIGHT,
  AVATAR_SHEET_WIDTH,
  CLOTH_COLORS,
  HAIR_COLORS,
  SKIN_TONES,
  avatarFrameRect,
  type AccessoryStyle,
  type AvatarAppearance,
  type Direction,
  type HairStyle,
  type PantsStyle,
  type ShirtStyle,
  type ShoesStyle,
} from '@vo/shared';

/**
 * Compositor puro da spritesheet de avatar (stub da Fase 1).
 *
 * Desenha uma silhueta em camadas (corpo → calça → sapato → camisa → cabelo →
 * acessório) com as cores das paletas de `@vo/shared`, no layout exato de
 * `AVATAR_SHEET`. Não depende de DOM: roda no Node e nos testes. O agente
 * Avatares troca a arte na Fase 2 mantendo esta API.
 */

/** Pixels RGBA, linha a linha, prontos para virar `ImageData`. */
export interface AvatarPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

type Rgb = readonly [number, number, number];

const FW = AVATAR_SHEET.frameWidth;
const FH = AVATAR_SHEET.frameHeight;

const OUTLINE: Rgb = [27, 26, 38];
const EYE: Rgb = [31, 26, 23];
const WHITE: Rgb = [244, 244, 244];
const LIGHT_GRAY: Rgb = [201, 204, 209];
const LENS: Rgb = [17, 19, 24];

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Escurece (`f < 1`). */
function shade(c: Rgb, f: number): Rgb {
  return [Math.round(c[0] * f), Math.round(c[1] * f), Math.round(c[2] * f)];
}

/** Clareia, misturando com branco na proporção `f`. */
function tint(c: Rgb, f: number): Rgb {
  return [
    Math.round(c[0] + (255 - c[0]) * f),
    Math.round(c[1] + (255 - c[1]) * f),
    Math.round(c[2] + (255 - c[2]) * f),
  ];
}

function luminance(c: Rgb): number {
  return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
}

interface Palette {
  skin: Rgb;
  skinShade: Rgb;
  hair: Rgb;
  hairShade: Rgb;
  hairLight: Rgb;
  shirt: Rgb;
  shirtShade: Rgb;
  shirtLight: Rgb;
  pants: Rgb;
  pantsShade: Rgb;
  pantsLight: Rgb;
  shoes: Rgb;
  shoesShade: Rgb;
  sole: Rgb;
  accessory: Rgb;
  accessoryShade: Rgb;
}

function paletteOf(a: AvatarAppearance): Palette {
  const skin = hexToRgb(SKIN_TONES[a.skin]);
  const hair = hexToRgb(HAIR_COLORS[a.hair.color]);
  const shirt = hexToRgb(CLOTH_COLORS[a.shirt.color]);
  const pants = hexToRgb(CLOTH_COLORS[a.pants.color]);
  const shoes = hexToRgb(CLOTH_COLORS[a.shoes.color]);
  const accessory = hexToRgb(CLOTH_COLORS[a.accessory.color]);
  return {
    skin,
    skinShade: shade(skin, 0.86),
    hair,
    hairShade: shade(hair, 0.78),
    hairLight: tint(hair, 0.25),
    shirt,
    shirtShade: shade(shirt, 0.8),
    shirtLight: tint(shirt, 0.35),
    pants,
    pantsShade: shade(pants, 0.78),
    pantsLight: tint(pants, 0.25),
    shoes,
    shoesShade: shade(shoes, 0.72),
    sole: luminance(shoes) > 0.8 ? LIGHT_GRAY : WHITE,
    accessory,
    accessoryShade: shade(accessory, 0.75),
  };
}

/** Tela de um frame (32×64) com primitivas de retângulo. Coordenadas inclusivas. */
class FramePainter {
  readonly data = new Uint8ClampedArray(FW * FH * 4);

  px(x: number, y: number, c: Rgb): void {
    if (x < 0 || y < 0 || x >= FW || y >= FH) return;
    const i = (y * FW + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = 255;
  }

  rect(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.px(x, y, c);
  }

  /** Retângulo sem os quatro cantos. */
  round(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
    this.rect(x0 + 1, y0, x1 - 1, y0, c);
    if (y1 - y0 >= 2) this.rect(x0, y0 + 1, x1, y1 - 1, c);
    if (y1 > y0) this.rect(x0 + 1, y1, x1 - 1, y1, c);
  }

  /** Retângulo sem os dois cantos de cima. */
  roundTop(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
    this.rect(x0 + 1, y0, x1 - 1, y0, c);
    this.rect(x0, y0 + 1, x1, y1, c);
  }

  opaque(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= FW || y >= FH) return false;
    return this.data[(y * FW + x) * 4 + 3] === 255;
  }

  /** Contorno escuro de 1 px em volta da silhueta (vizinhança de 4). */
  outline(c: Rgb): void {
    const marks: number[] = [];
    for (let y = 0; y < FH; y++) {
      for (let x = 0; x < FW; x++) {
        if (this.opaque(x, y)) continue;
        if (
          this.opaque(x - 1, y) ||
          this.opaque(x + 1, y) ||
          this.opaque(x, y - 1) ||
          this.opaque(x, y + 1)
        ) {
          marks.push(x, y);
        }
      }
    }
    for (let i = 0; i < marks.length; i += 2) this.px(marks[i]!, marks[i + 1]!, c);
  }
}

/**
 * Pose de cada frame: `bob` sobe o tronco, `lift*` levanta um pé, `arm*` balança
 * os braços. Frame 0 = parado; 1–4 = ciclo de caminhada.
 */
interface Pose {
  bob: number;
  liftL: number;
  liftR: number;
  armL: number;
  armR: number;
}

const POSES: readonly Pose[] = [
  { bob: 0, liftL: 0, liftR: 0, armL: 0, armR: 0 },
  { bob: 0, liftL: 2, liftR: 0, armL: 1, armR: -1 },
  { bob: -1, liftL: 0, liftR: 0, armL: 0, armR: 0 },
  { bob: 0, liftL: 0, liftR: 2, armL: -1, armR: 1 },
  { bob: -1, liftL: 0, liftR: 0, armL: 0, armR: 0 },
];

/** Frente (SE/SW) ou costas (NE/NW). A arte base olha para a direita; SW e NW são espelhos. */
type View = 'front' | 'back';

function drawBody(p: FramePainter, c: Palette, view: View, pose: Pose): void {
  const u = pose.bob;
  // Pernas e braços de pele: aparecem com short, saia, regata e sandália.
  p.rect(11, 44 + u, 15, 55 - pose.liftL, c.skin);
  p.rect(16, 44 + u, 20, 55 - pose.liftR, c.skin);
  p.rect(8, 32 + u + pose.armL, 9, 44 + u + pose.armL, c.skin);
  p.rect(22, 32 + u + pose.armR, 23, 44 + u + pose.armR, c.skin);
  // Pescoço e cabeça.
  p.rect(14, 29 + u, 17, 30 + u, c.skinShade);
  p.round(11, 17 + u, 20, 28 + u, c.skin);
  p.rect(11, 19 + u, 11, 26 + u, c.skinShade);
  if (view === 'front') {
    p.rect(14, 22 + u, 14, 23 + u, EYE);
    p.rect(19, 22 + u, 19, 23 + u, EYE);
    p.rect(16, 26 + u, 17, 26 + u, c.skinShade);
  }
}

function drawPants(p: FramePainter, style: PantsStyle, c: Palette, pose: Pose): void {
  const top = 43 + pose.bob;
  const bottomL = 55 - pose.liftL;
  const bottomR = 55 - pose.liftR;
  switch (style) {
    case 'skirt':
      p.rect(11, top, 20, top + 1, c.pants);
      p.rect(10, top + 2, 21, top + 3, c.pants);
      p.rect(9, top + 4, 22, top + 7, c.pants);
      p.rect(9, top + 7, 22, top + 7, c.pantsShade);
      return;
    case 'shorts':
      p.rect(11, top, 20, top + 3, c.pants);
      p.rect(11, top, 15, Math.min(bottomL, top + 7), c.pants);
      p.rect(16, top, 20, Math.min(bottomR, top + 7), c.pants);
      p.rect(15, top + 4, 15, Math.min(bottomL, top + 7), c.pantsShade);
      return;
    case 'jeans':
    case 'chinos':
    case 'joggers':
      p.rect(11, top, 20, top + 3, c.pants);
      p.rect(11, top, 15, bottomL, c.pants);
      p.rect(16, top, 20, bottomR, c.pants);
      p.rect(15, top + 4, 15, bottomL, c.pantsShade);
      if (style === 'jeans') {
        p.rect(12, top + 1, 13, top + 1, c.pantsLight);
        p.rect(18, top + 1, 19, top + 1, c.pantsLight);
      } else if (style === 'chinos') {
        p.rect(11, top, 20, top, c.pantsShade);
      } else {
        p.rect(11, bottomL - 1, 15, bottomL, c.pantsShade);
        p.rect(16, bottomR - 1, 20, bottomR, c.pantsShade);
      }
      return;
    default:
      assertNever(style);
  }
}

function drawShoes(p: FramePainter, style: ShoesStyle, c: Palette, pose: Pose): void {
  const feet = [
    { x0: 10, x1: 15, legX0: 11, legX1: 15, lift: pose.liftL },
    { x0: 16, x1: 21, legX0: 16, legX1: 20, lift: pose.liftR },
  ];
  for (const f of feet) {
    const bottom = 59 - f.lift;
    switch (style) {
      case 'sneakers':
        p.rect(f.x0, bottom - 3, f.x1, bottom - 1, c.shoes);
        p.rect(f.x0, bottom, f.x1, bottom, c.sole);
        break;
      case 'boots':
        p.rect(f.legX0, bottom - 6, f.legX1, bottom - 4, c.shoes);
        p.rect(f.x0, bottom - 3, f.x1, bottom - 1, c.shoes);
        p.rect(f.x0, bottom, f.x1, bottom, c.shoesShade);
        break;
      case 'loafers':
        p.rect(f.x0, bottom - 2, f.x1, bottom - 1, c.shoes);
        p.rect(f.x0, bottom, f.x1, bottom, c.shoesShade);
        break;
      case 'sandals':
        p.rect(f.x0, bottom - 3, f.x1, bottom - 1, c.skin);
        p.rect(f.x0, bottom - 2, f.x1, bottom - 2, c.shoes);
        p.rect(f.x0, bottom, f.x1, bottom, c.shoesShade);
        break;
      default:
        assertNever(style);
    }
  }
}

function drawShirt(p: FramePainter, style: ShirtStyle, c: Palette, view: View, pose: Pose): void {
  const u = pose.bob;
  const top = 31 + u;
  const bottom = 43 + u;
  const sleeves = (lastRow: number, color: Rgb) => {
    p.rect(8, 32 + u + pose.armL, 9, lastRow + u + pose.armL, color);
    p.rect(22, 32 + u + pose.armR, 23, lastRow + u + pose.armR, color);
  };

  if (style === 'tank') {
    p.roundTop(11, top, 20, bottom, c.shirt);
    p.rect(11, bottom, 20, bottom, c.shirtShade);
    if (view === 'front') p.rect(14, top, 17, top + 1, c.skin);
    return;
  }

  p.roundTop(10, top, 21, bottom, c.shirt);
  p.rect(10, top + 1, 10, bottom - 1, c.shirtShade);
  p.rect(10, bottom, 21, bottom, c.shirtShade);

  switch (style) {
    case 'tshirt':
      sleeves(35, c.shirt);
      if (view === 'front') p.rect(14, top, 17, top, c.shirtShade);
      return;
    case 'stripes':
      sleeves(35, c.shirt);
      for (let y = top + 2; y < bottom; y += 3) p.rect(11, y, 21, y, c.shirtLight);
      p.rect(8, 33 + u + pose.armL, 9, 33 + u + pose.armL, c.shirtLight);
      p.rect(22, 33 + u + pose.armR, 23, 33 + u + pose.armR, c.shirtLight);
      return;
    case 'polo':
      sleeves(35, c.shirt);
      if (view === 'front') {
        p.rect(13, top, 18, top + 1, c.shirtLight);
        p.rect(15, top + 2, 16, top + 4, c.shirtShade);
      } else {
        p.rect(13, top, 18, top, c.shirtLight);
      }
      return;
    case 'longsleeve':
      sleeves(42, c.shirt);
      if (view === 'front') p.rect(14, top, 17, top, c.shirtShade);
      return;
    case 'sweater':
      sleeves(42, c.shirt);
      p.rect(8, 41 + u + pose.armL, 9, 42 + u + pose.armL, c.shirtShade);
      p.rect(22, 41 + u + pose.armR, 23, 42 + u + pose.armR, c.shirtShade);
      p.rect(10, bottom - 1, 21, bottom, c.shirtShade);
      if (view === 'front') p.rect(13, top, 18, top, c.shirtShade);
      return;
    case 'hoodie':
      sleeves(42, c.shirt);
      if (view === 'front') {
        p.rect(12, top - 1, 19, top, c.shirtShade);
        p.px(14, top + 1, c.shirtLight);
        p.px(17, top + 1, c.shirtLight);
        p.rect(12, top + 7, 19, top + 10, c.shirtShade);
      } else {
        p.round(11, top - 2, 20, top + 3, c.shirtShade);
      }
      return;
    case 'blazer':
      sleeves(42, c.shirt);
      if (view === 'front') {
        p.rect(14, top, 17, top + 3, WHITE);
        p.rect(15, top + 4, 16, top + 5, WHITE);
        p.rect(13, top, 13, top + 5, c.shirtShade);
        p.rect(18, top, 18, top + 5, c.shirtShade);
        p.px(15, top + 8, c.shirtShade);
        p.px(15, top + 10, c.shirtShade);
      }
      return;
    default:
      assertNever(style);
  }
}

function drawHair(p: FramePainter, style: HairStyle, c: Palette, view: View, u: number): void {
  if (style === 'none') return;
  const spikes = () => {
    for (const sx of [11, 14, 17, 20]) {
      p.rect(sx, 13 + u, sx + 1, 14 + u, c.hair);
      p.px(sx, 12 + u, c.hair);
    }
  };
  const bun = () => {
    p.round(13, 11 + u, 18, 14 + u, c.hair);
    p.rect(14, 14 + u, 17, 14 + u, c.hairShade);
  };

  if (view === 'back') {
    switch (style) {
      case 'buzz':
        p.round(11, 16 + u, 20, 25 + u, c.hairShade);
        return;
      case 'long':
        p.round(9, 15 + u, 22, 33 + u, c.hair);
        p.rect(15, 18 + u, 16, 32 + u, c.hairShade);
        return;
      case 'curly':
        p.round(9, 14 + u, 22, 27 + u, c.hair);
        for (const bx of [10, 13, 16, 19]) p.rect(bx, 13 + u, bx + 1, 13 + u, c.hair);
        for (const by of [17, 21, 25]) {
          p.px(8, by + u, c.hair);
          p.px(23, by + u, c.hair);
        }
        return;
      case 'short':
      case 'bun':
      case 'spiky':
      case 'ponytail':
        p.round(10, 15 + u, 21, 26 + u, c.hair);
        p.rect(12, 16 + u, 19, 16 + u, c.hairLight);
        if (style === 'bun') bun();
        if (style === 'spiky') spikes();
        if (style === 'ponytail') {
          p.rect(14, 23 + u, 17, 24 + u, c.hairShade);
          p.rect(14, 27 + u, 17, 30 + u, c.hair);
          p.rect(15, 31 + u, 16, 36 + u, c.hair);
        }
        return;
      default:
        assertNever(style);
    }
  }

  // Frente, olhando para a direita: mais cabelo do lado de trás da cabeça (esquerda).
  switch (style) {
    case 'buzz':
      p.round(11, 16 + u, 20, 18 + u, c.hairShade);
      p.rect(11, 19 + u, 12, 21 + u, c.hairShade);
      return;
    case 'long':
      p.round(10, 15 + u, 21, 19 + u, c.hair);
      p.rect(9, 18 + u, 12, 33 + u, c.hair);
      p.rect(20, 19 + u, 21, 30 + u, c.hair);
      p.rect(13, 16 + u, 17, 16 + u, c.hairLight);
      return;
    case 'curly':
      p.round(9, 14 + u, 22, 20 + u, c.hair);
      for (const bx of [10, 13, 16, 19]) p.rect(bx, 13 + u, bx + 1, 13 + u, c.hair);
      p.rect(9, 21 + u, 11, 26 + u, c.hair);
      p.px(8, 22 + u, c.hair);
      p.px(8, 25 + u, c.hair);
      p.rect(20, 21 + u, 21, 22 + u, c.hair);
      p.rect(12, 15 + u, 14, 15 + u, c.hairLight);
      return;
    case 'short':
    case 'bun':
    case 'spiky':
    case 'ponytail':
      p.round(10, 15 + u, 21, 19 + u, c.hair);
      p.rect(10, 20 + u, 12, 24 + u, c.hair);
      p.rect(20, 20 + u, 21, 21 + u, c.hair);
      p.rect(14, 16 + u, 17, 16 + u, c.hairLight);
      if (style === 'bun') bun();
      if (style === 'spiky') spikes();
      if (style === 'ponytail') {
        p.rect(9, 20 + u, 9, 21 + u, c.hairShade);
        p.rect(7, 21 + u, 9, 28 + u, c.hair);
        p.rect(8, 29 + u, 9, 31 + u, c.hair);
      }
      return;
    default:
      assertNever(style);
  }
}

function drawAccessory(
  p: FramePainter,
  style: AccessoryStyle,
  c: Palette,
  view: View,
  u: number,
): void {
  switch (style) {
    case 'none':
      return;
    case 'glasses':
      if (view === 'back') return;
      for (const lx of [13, 18]) {
        p.rect(lx, 21 + u, lx + 2, 21 + u, c.accessory);
        p.rect(lx, 24 + u, lx + 2, 24 + u, c.accessory);
        p.rect(lx, 22 + u, lx, 23 + u, c.accessory);
        p.rect(lx + 2, 22 + u, lx + 2, 23 + u, c.accessory);
      }
      p.rect(16, 21 + u, 17, 21 + u, c.accessory);
      return;
    case 'sunglasses':
      if (view === 'back') return;
      p.rect(13, 21 + u, 15, 23 + u, LENS);
      p.rect(18, 21 + u, 20, 23 + u, LENS);
      p.rect(13, 21 + u, 20, 21 + u, c.accessory);
      p.px(14, 22 + u, LIGHT_GRAY);
      p.px(19, 22 + u, LIGHT_GRAY);
      return;
    case 'cap':
      p.round(10, 13 + u, 21, 18 + u, c.accessory);
      p.rect(10, 18 + u, 21, 18 + u, c.accessoryShade);
      if (view === 'front') p.rect(17, 18 + u, 24, 19 + u, c.accessoryShade);
      else p.rect(14, 17 + u, 17, 18 + u, c.accessoryShade);
      return;
    case 'headphones':
      p.rect(11, 13 + u, 20, 14 + u, c.accessoryShade);
      p.rect(9, 20 + u, 10, 25 + u, c.accessory);
      p.rect(21, 20 + u, 22, 25 + u, c.accessory);
      return;
    default:
      assertNever(style);
  }
}

function assertNever(value: never): never {
  throw new Error(`Estilo de avatar desconhecido: ${String(value)}`);
}

function clampFrame(frame: number): number {
  if (!Number.isFinite(frame)) return 0;
  return Math.max(0, Math.min(AVATAR_SHEET.framesPerDirection - 1, Math.floor(frame)));
}

/** Desenha um frame na orientação base (olhando para a direita). */
function drawBaseFrame(
  a: AvatarAppearance,
  view: View,
  frame: number,
): Uint8ClampedArray<ArrayBuffer> {
  const pose = POSES[frame]!;
  const c = paletteOf(a);
  const p = new FramePainter();
  drawBody(p, c, view, pose);
  drawPants(p, a.pants.style, c, pose);
  drawShoes(p, a.shoes.style, c, pose);
  drawShirt(p, a.shirt.style, c, view, pose);
  drawHair(p, a.hair.style, c, view, pose.bob);
  drawAccessory(p, a.accessory.style, c, view, pose.bob);
  p.outline(OUTLINE);
  return p.data;
}

function viewOf(direction: Direction): { view: View; mirror: boolean } {
  switch (direction) {
    case 'SE':
      return { view: 'front', mirror: false };
    case 'SW':
      return { view: 'front', mirror: true };
    case 'NE':
      return { view: 'back', mirror: false };
    case 'NW':
      return { view: 'back', mirror: true };
    default:
      return assertNever(direction);
  }
}

/** Copia um frame 32×64 para `target` em (ox, oy), espelhando na horizontal se pedido. */
function blit(
  target: Uint8ClampedArray,
  targetWidth: number,
  frame: Uint8ClampedArray,
  ox: number,
  oy: number,
  mirror: boolean,
): void {
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const sx = mirror ? FW - 1 - x : x;
      const si = (y * FW + sx) * 4;
      const ti = ((oy + y) * targetWidth + ox + x) * 4;
      target[ti] = frame[si]!;
      target[ti + 1] = frame[si + 1]!;
      target[ti + 2] = frame[si + 2]!;
      target[ti + 3] = frame[si + 3]!;
    }
  }
}

/** Spritesheet completa (160×256): linha = direção, coluna = frame (0 parado, 1–4 andando). */
export function composeAvatarSheet(a: AvatarAppearance): AvatarPixels {
  const width = AVATAR_SHEET_WIDTH;
  const height = AVATAR_SHEET_HEIGHT;
  const data = new Uint8ClampedArray(width * height * 4);
  const base = new Map<string, Uint8ClampedArray>();
  for (const direction of AVATAR_SHEET.directions) {
    const { view, mirror } = viewOf(direction);
    for (let frame = 0; frame < AVATAR_SHEET.framesPerDirection; frame++) {
      const key = `${view}:${frame}`;
      let pixels = base.get(key);
      if (!pixels) {
        pixels = drawBaseFrame(a, view, frame);
        base.set(key, pixels);
      }
      const r = avatarFrameRect(direction, frame);
      blit(data, width, pixels, r.x, r.y, mirror);
    }
  }
  return { width, height, data };
}

/** Um único frame (32×64). Frames fora de 0–4 são limitados à faixa válida. */
export function composeAvatarFrame(
  a: AvatarAppearance,
  direction: Direction,
  frame = 0,
): AvatarPixels {
  const { view, mirror } = viewOf(direction);
  const data = new Uint8ClampedArray(FW * FH * 4);
  blit(data, FW, drawBaseFrame(a, view, clampFrame(frame)), 0, 0, mirror);
  return { width: FW, height: FH, data };
}
