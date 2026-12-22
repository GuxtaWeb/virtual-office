import { describe, expect, it } from 'vitest';
import { gridLayout } from './grid-layout';

const GAP = 12;

/** Largura da maior tela 16:9 possível com `columns` colunas, sem arredondar. */
function widthWith(columns: number, count: number, width: number, height: number): number {
  const rows = Math.ceil(count / columns);
  const byWidth = (width - GAP * (columns - 1)) / columns;
  const byHeight = (((height - GAP * (rows - 1)) / rows) * 16) / 9;
  return Math.min(byWidth, byHeight);
}

describe('gridLayout', () => {
  it('1 pessoa: a tela toma a área inteira, no limite da largura ou da altura', () => {
    expect(gridLayout(1, 1600, 900, GAP)).toEqual({
      columns: 1,
      tileWidth: 1600,
      tileHeight: 900,
    });
    // Mais larga que 16:9: quem limita é a altura.
    expect(gridLayout(1, 2000, 450, GAP)).toEqual({ columns: 1, tileWidth: 800, tileHeight: 450 });
    // Mais alta que 16:9: quem limita é a largura.
    expect(gridLayout(1, 800, 900, GAP)).toEqual({ columns: 1, tileWidth: 800, tileHeight: 450 });
  });

  it('2 pessoas: lado a lado na área larga, uma sobre a outra na estreita', () => {
    expect(gridLayout(2, 1292, 500, GAP)).toEqual({ columns: 2, tileWidth: 640, tileHeight: 360 });
    expect(gridLayout(2, 400, 700, GAP)).toEqual({ columns: 1, tileWidth: 400, tileHeight: 225 });
  });

  it('5 pessoas: 3 em cima e 2 embaixo; com o chat aberto, 2, 2 e 1', () => {
    expect(gridLayout(5, 1256, 510, GAP)).toMatchObject({ columns: 3 });
    expect(gridLayout(5, 560, 560, GAP)).toMatchObject({ columns: 2 });
  });

  it('12 pessoas: 4 colunas por 3 linhas', () => {
    expect(gridLayout(12, 1256, 510, GAP)).toMatchObject({ columns: 4 });
  });

  it('empate no tamanho: fica com menos colunas (2 e 2, e não 3 e 1)', () => {
    // A altura limita: com 2 ou 3 colunas são 2 linhas e a mesma tela.
    expect(widthWith(2, 4, 1200, 436)).toBe(widthWith(3, 4, 1200, 436));
    expect(gridLayout(4, 1200, 436, GAP)).toMatchObject({ columns: 2 });
  });

  it('em qualquer janela, as telas são 16:9, cabem na área e nenhum outro arranjo é maior', () => {
    for (const count of [1, 2, 3, 5, 7, 12, 50]) {
      for (const width of [320, 656, 912, 1256, 1900]) {
        for (const height of [180, 436, 510, 880]) {
          const { columns, tileWidth, tileHeight } = gridLayout(count, width, height, GAP);
          const rows = Math.ceil(count / columns);
          expect(tileWidth / tileHeight).toBeCloseTo(16 / 9, 6);
          expect(columns * tileWidth + (columns - 1) * GAP).toBeLessThanOrEqual(width);
          expect(rows * tileHeight + (rows - 1) * GAP).toBeLessThanOrEqual(height);
          for (let other = 1; other <= count; other++) {
            expect(tileWidth).toBeGreaterThan(widthWith(other, count, width, height) - 1);
          }
        }
      }
    }
  });

  it('sem área (antes de medir, ou janela mínima), o tamanho é zero e nunca negativo', () => {
    expect(gridLayout(3, 0, 0, GAP)).toEqual({ columns: 1, tileWidth: 0, tileHeight: 0 });
    expect(gridLayout(12, 5, 5, GAP)).toMatchObject({ tileWidth: 0, tileHeight: 0 });
  });
});
