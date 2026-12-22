import { FLOOR_KINDS, FURNITURE_KINDS, WALL_KINDS } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { CELL_FRAMES, cellFrame, renderCell, thumbnail } from './map-editor-art';
import { alphaAt } from './pixels';

const opaque = (p: { width: number; height: number; data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i]! > 0) n++;
  return n;
};

describe('renderCell', () => {
  it('tem um quadro para cada combinação de lados', () => {
    expect(CELL_FRAMES).toHaveLength(16);
    expect(new Set(CELL_FRAMES).size).toBe(16);
    expect(cellFrame({ NE: true, SE: false, SW: true, NW: false })).toBe('NE SW');
    expect(cellFrame({ NE: false, SE: false, SW: false, NW: false })).toBe('');
  });

  it('preenche de leve o losango e marca só os lados pedidos', () => {
    const inner = renderCell('');
    const middle = alphaAt(inner, 32, 16);
    expect(middle).toBeGreaterThan(0);
    // Meio de cada lado do losango 64 × 32.
    const sides = { NE: [47, 8], SE: [47, 23], SW: [16, 23], NW: [16, 8] } as const;
    for (const [side, [x, y]] of Object.entries(sides)) {
      expect(alphaAt(inner, x, y), `sem ${side}`).toBe(middle);
      expect(alphaAt(renderCell(side), x, y), side).toBeGreaterThan(middle * 2);
    }
    expect(alphaAt(inner, 0, 0)).toBe(0);
  });
});

describe('thumbnail', () => {
  it('desenha cada item das paletas, com desenhos diferentes', () => {
    const seen = new Set<string>();
    const items = [
      ...FLOOR_KINDS.map((kind) => ({ layer: 'floor', kind }) as const),
      ...WALL_KINDS.map((kind) => ({ layer: 'wall', kind }) as const),
      ...FURNITURE_KINDS.map((kind) => ({ layer: 'furniture', kind }) as const),
    ];
    for (const item of items) {
      const art = thumbnail(item);
      expect(opaque(art), item.kind).toBeGreaterThan(100);
      seen.add(`${art.width}×${art.height}:${art.data.join('').slice(0, 20_000)}`);
    }
    expect(seen.size).toBe(items.length);
  });
});
