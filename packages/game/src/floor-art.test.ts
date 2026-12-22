import { FLOOR_KINDS, tileToScreen, type FloorKind } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import {
  FLOOR_VARIANTS,
  buildFloorAtlas,
  floorFrameName,
  floorVariant,
  renderFloorTile,
  renderTileMarker,
  renderZoneOverlay,
} from './floor-art';
import { alphaAt, rgbAt, type Pixels } from './pixels';

function insideDiamond(x: number, y: number): boolean {
  return Math.abs(x + 0.5 - 32) + 2 * Math.abs(y + 0.5 - 16) < 32;
}

function averageColor(p: Pixels): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      if (alphaAt(p, x, y) === 0) continue;
      const c = rgbAt(p, x, y);
      r += c[0];
      g += c[1];
      b += c[2];
      n++;
    }
  }
  return [r / n, g / n, b / n];
}

describe('renderFloorTile', () => {
  it.each(FLOOR_KINDS)('%s: losango 64×32 opaco por dentro e vazio por fora', (kind) => {
    for (let v = 0; v < FLOOR_VARIANTS; v++) {
      const tile = renderFloorTile(kind, v);
      expect(tile.width).toBe(64);
      expect(tile.height).toBe(32);
      let opaque = 0;
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 64; x++) {
          const a = alphaAt(tile, x, y);
          expect(a).toBe(insideDiamond(x, y) ? 255 : 0);
          if (a) opaque++;
        }
      }
      expect(opaque).toBe(1024);
    }
  });

  it('é determinístico e as variantes mudam o desenho', () => {
    for (const kind of FLOOR_KINDS) {
      const a = renderFloorTile(kind, 0);
      expect(renderFloorTile(kind, 0).data).toEqual(a.data);
      expect(renderFloorTile(kind, 1).data).not.toEqual(a.data);
    }
  });

  it('cada tipo tem a sua cor: madeira quente, carpete azul, piso branco claro', () => {
    const avg = (k: FloorKind) => averageColor(renderFloorTile(k, 0));
    const wood = avg('wood');
    expect(wood[0]).toBeGreaterThan(wood[2] + 40);
    const blue = avg('carpet-blue');
    expect(blue[2]).toBeGreaterThan(blue[0] + 30);
    const gray = avg('carpet-gray');
    expect(Math.abs(gray[0] - gray[2])).toBeLessThan(25);
    const white = avg('tile-white');
    expect(Math.min(...white)).toBeGreaterThan(190);
    const concrete = avg('concrete');
    expect(Math.abs(concrete[0] - concrete[2])).toBeLessThan(20);
    expect(Math.max(...concrete)).toBeLessThan(Math.min(...white));
  });

  it('tem textura: não é uma cor chapada', () => {
    for (const kind of FLOOR_KINDS) {
      const tile = renderFloorTile(kind, 2);
      const colors = new Set<string>();
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 64; x++) if (alphaAt(tile, x, y)) colors.add(rgbAt(tile, x, y).join());
      }
      expect(colors.size).toBeGreaterThan(4);
    }
  });

  it('tiles vizinhos cobrem o chão sem buraco nem sobreposição', () => {
    const cover = new Map<string, number>();
    for (let ty = 0; ty < 3; ty++) {
      for (let tx = 0; tx < 3; tx++) {
        const tile = renderFloorTile('tile-white', floorVariant(tx, ty));
        const c = tileToScreen({ x: tx, y: ty });
        for (let y = 0; y < 32; y++) {
          for (let x = 0; x < 64; x++) {
            if (!alphaAt(tile, x, y)) continue;
            const key = `${c.x - 32 + x},${c.y - 16 + y}`;
            cover.set(key, (cover.get(key) ?? 0) + 1);
          }
        }
      }
    }
    for (const n of cover.values()) expect(n).toBe(1);
    // O losango do tile do meio fica inteiro coberto, inclusive as bordas com os vizinhos.
    const mid = tileToScreen({ x: 1, y: 1 });
    for (let y = mid.y - 16; y < mid.y + 16; y++) {
      for (let x = mid.x - 32; x < mid.x + 32; x++) {
        if (insideDiamond(x - (mid.x - 32), y - (mid.y - 16)))
          expect(cover.get(`${x},${y}`)).toBe(1);
      }
    }
  });
});

describe('floorVariant', () => {
  it('é estável por posição e usa todas as variantes', () => {
    expect(floorVariant(3, 4)).toBe(floorVariant(3, 4));
    const seen = new Set<number>();
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) seen.add(floorVariant(x, y));
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });
});

describe('buildFloorAtlas', () => {
  it('tem um quadro por tipo e variante, mais o da sala trancada, sem sobreposição', () => {
    const atlas = buildFloorAtlas();
    const names = atlas.frames.map((f) => f.name);
    for (const kind of FLOOR_KINDS) {
      for (let v = 0; v < FLOOR_VARIANTS; v++) expect(names).toContain(floorFrameName(kind, v));
    }
    expect(names).toContain('zone-locked');
    for (const a of atlas.frames) {
      expect(a.x + a.w).toBeLessThanOrEqual(atlas.pixels.width);
      expect(a.y + a.h).toBeLessThanOrEqual(atlas.pixels.height);
      for (const b of atlas.frames) {
        if (a === b) continue;
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('o quadro guarda exatamente a textura do tile', () => {
    const atlas = buildFloorAtlas();
    const frame = atlas.frames.find((f) => f.name === floorFrameName('wood', 2))!;
    const tile = renderFloorTile('wood', 2);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        expect(alphaAt(atlas.pixels, frame.x + x, frame.y + y)).toBe(alphaAt(tile, x, y));
        expect(rgbAt(atlas.pixels, frame.x + x, frame.y + y)).toEqual(rgbAt(tile, x, y));
      }
    }
  });
});

describe('sobreposições do chão', () => {
  it('sala trancada: hachura vermelha translúcida só dentro do losango', () => {
    const p = renderZoneOverlay();
    let translucent = 0;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const a = alphaAt(p, x, y);
        if (!insideDiamond(x, y)) expect(a).toBe(0);
        else {
          expect(a).toBeGreaterThan(0);
          expect(a).toBeLessThan(255);
          translucent++;
          const [r, g] = rgbAt(p, x, y);
          expect(r).toBeGreaterThan(g);
        }
      }
    }
    expect(translucent).toBe(1024);
  });

  it.each(['hover', 'self', 'blocked'] as const)(
    'marcador %s tem contorno dentro do tile',
    (kind) => {
      const p = renderTileMarker(kind);
      expect(p.width).toBe(64);
      expect(p.height).toBe(32);
      let strong = 0;
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 64; x++) {
          const a = alphaAt(p, x, y);
          if (!insideDiamond(x, y)) expect(a).toBe(0);
          if (a >= 200) strong++;
        }
      }
      expect(strong).toBeGreaterThan(40);
    },
  );
});
