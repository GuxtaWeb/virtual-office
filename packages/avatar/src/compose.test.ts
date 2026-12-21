import {
  AVATAR_SHEET,
  CLOTH_COLORS,
  DEFAULT_AVATAR,
  HAIR_COLORS,
  SKIN_TONES,
  avatarFrameRect,
  randomAvatar,
  type AvatarAppearance,
  type Direction,
} from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { composeAvatarFrame, composeAvatarSheet, type AvatarPixels } from './compose';

const { frameWidth: FW, frameHeight: FH, directions, framesPerDirection } = AVATAR_SHEET;

function alphaAt(p: AvatarPixels, x: number, y: number): number {
  return p.data[(y * p.width + x) * 4 + 3]!;
}

/** Bytes RGBA de um frame da spritesheet, linha a linha. */
function frameBytes(p: AvatarPixels, direction: Direction, frame: number): number[] {
  const r = avatarFrameRect(direction, frame);
  const out: number[] = [];
  for (let y = r.y; y < r.y + r.h; y++) {
    const start = (y * p.width + r.x) * 4;
    out.push(...p.data.subarray(start, start + r.w * 4));
  }
  return out;
}

function opaqueCount(p: AvatarPixels, direction: Direction, frame: number): number {
  const r = avatarFrameRect(direction, frame);
  let n = 0;
  for (let y = r.y; y < r.y + r.h; y++) {
    for (let x = r.x; x < r.x + r.w; x++) if (alphaAt(p, x, y) === 255) n++;
  }
  return n;
}

function hasColor(p: AvatarPixels, hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  for (let i = 0; i < p.data.length; i += 4) {
    if (p.data[i] === r && p.data[i + 1] === g && p.data[i + 2] === b && p.data[i + 3] === 255)
      return true;
  }
  return false;
}

const ALL_FRAMES = directions.flatMap((direction) =>
  Array.from({ length: framesPerDirection }, (_, frame) => ({ direction, frame })),
);

describe('composeAvatarSheet', () => {
  it('gera a spritesheet 160×256 no layout de AVATAR_SHEET', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    expect(sheet.width).toBe(160);
    expect(sheet.height).toBe(256);
    expect(sheet.width).toBe(FW * framesPerDirection);
    expect(sheet.height).toBe(FH * directions.length);
    expect(sheet.data).toBeInstanceOf(Uint8ClampedArray);
    expect(sheet.data.length).toBe(160 * 256 * 4);
  });

  it('cada um dos 20 frames tem pixels opacos', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    expect(ALL_FRAMES).toHaveLength(20);
    for (const { direction, frame } of ALL_FRAMES) {
      expect(opaqueCount(sheet, direction, frame), `${direction}/${frame}`).toBeGreaterThan(200);
    }
  });

  it('o frame 0 (parado) difere do frame 1 (caminhada) em todas as direções', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    for (const direction of directions) {
      expect(frameBytes(sheet, direction, 1), direction).not.toEqual(
        frameBytes(sheet, direction, 0),
      );
    }
  });

  it('os pés terminam em anchorY e nada fica abaixo dele', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    for (const { direction, frame } of ALL_FRAMES) {
      const r = avatarFrameRect(direction, frame);
      let lowest = -1;
      for (let y = 0; y < FH; y++) {
        for (let x = 0; x < FW; x++) if (alphaAt(sheet, r.x + x, r.y + y) > 0) lowest = y;
      }
      expect(lowest, `${direction}/${frame}`).toBe(AVATAR_SHEET.anchorY);
    }
  });

  it('o fundo de cada frame é transparente', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    for (const { direction, frame } of ALL_FRAMES) {
      const r = avatarFrameRect(direction, frame);
      expect(alphaAt(sheet, r.x, r.y)).toBe(0);
      expect(alphaAt(sheet, r.x + FW - 1, r.y + FH - 1)).toBe(0);
    }
  });

  it('usa as cores das paletas de @vo/shared (pele, cabelo, camisa, calça e sapato)', () => {
    const look: AvatarAppearance = {
      skin: 'skin-5',
      hair: { style: 'short', color: 'ginger' },
      shirt: { style: 'tshirt', color: 'red' },
      pants: { style: 'jeans', color: 'olive' },
      shoes: { style: 'boots', color: 'purple' },
      accessory: { style: 'none', color: 'black' },
    };
    const sheet = composeAvatarSheet(look);
    expect(hasColor(sheet, SKIN_TONES['skin-5'])).toBe(true);
    expect(hasColor(sheet, HAIR_COLORS.ginger)).toBe(true);
    expect(hasColor(sheet, CLOTH_COLORS.red)).toBe(true);
    expect(hasColor(sheet, CLOTH_COLORS.olive)).toBe(true);
    expect(hasColor(sheet, CLOTH_COLORS.purple)).toBe(true);
  });

  it('é determinístico e muda quando a aparência muda', () => {
    const a = composeAvatarSheet(DEFAULT_AVATAR);
    const b = composeAvatarSheet(DEFAULT_AVATAR);
    expect(Array.from(b.data)).toEqual(Array.from(a.data));
    const other = composeAvatarSheet({ ...DEFAULT_AVATAR, skin: 'skin-8' });
    expect(Array.from(other.data)).not.toEqual(Array.from(a.data));
  });

  it('desenha qualquer aparência válida sem erro (todos os estilos)', () => {
    let seed = 7;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < 40; i++) {
      const sheet = composeAvatarSheet(randomAvatar(rng));
      for (const { direction, frame } of ALL_FRAMES) {
        expect(opaqueCount(sheet, direction, frame)).toBeGreaterThan(200);
      }
    }
  });
});

describe('composeAvatarFrame', () => {
  it('devolve um frame 32×64 igual ao recorte da spritesheet', () => {
    const sheet = composeAvatarSheet(DEFAULT_AVATAR);
    for (const { direction, frame } of ALL_FRAMES) {
      const single = composeAvatarFrame(DEFAULT_AVATAR, direction, frame);
      expect(single.width).toBe(FW);
      expect(single.height).toBe(FH);
      expect(Array.from(single.data)).toEqual(frameBytes(sheet, direction, frame));
    }
  });

  it('usa o frame 0 por padrão e limita frames fora da faixa', () => {
    const idle = composeAvatarFrame(DEFAULT_AVATAR, 'SW');
    expect(Array.from(idle.data)).toEqual(
      Array.from(composeAvatarFrame(DEFAULT_AVATAR, 'SW', 0).data),
    );
    const clamped = composeAvatarFrame(DEFAULT_AVATAR, 'SW', 99);
    expect(Array.from(clamped.data)).toEqual(
      Array.from(composeAvatarFrame(DEFAULT_AVATAR, 'SW', 4).data),
    );
  });
});
