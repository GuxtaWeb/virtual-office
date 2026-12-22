export interface GridLayout {
  columns: number;
  tileWidth: number;
  tileHeight: number;
}

/**
 * Colunas e tamanho das telas 16:9 que mais preenchem a área, para `count` pessoas. No empate,
 * menos colunas. A largura é inteira, para as telas de uma linha sempre caberem nela.
 */
export function gridLayout(count: number, width: number, height: number, gap: number): GridLayout {
  let best: GridLayout = { columns: 1, tileWidth: 0, tileHeight: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const byWidth = (width - gap * (columns - 1)) / columns;
    const byHeight = (((height - gap * (rows - 1)) / rows) * 16) / 9;
    const tileWidth = Math.floor(Math.min(byWidth, byHeight));
    if (tileWidth > best.tileWidth) {
      best = { columns, tileWidth, tileHeight: (tileWidth * 9) / 16 };
    }
  }
  return best;
}
