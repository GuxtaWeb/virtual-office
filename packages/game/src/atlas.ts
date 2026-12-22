/**
 * Empacotamento em prateleiras: põe os recortes da arte estática em poucas
 * páginas de textura, para o Phaser desenhar paredes e móveis com poucas trocas
 * de textura.
 */

export interface AtlasItem {
  key: string;
  width: number;
  height: number;
}

export interface AtlasPlacement {
  page: number;
  x: number;
  y: number;
}

export interface PackedAtlas {
  pages: Array<{ width: number; height: number }>;
  placements: Map<string, AtlasPlacement>;
}

/** 1 px de folga entre recortes, para o filtro nunca pegar o vizinho. */
const GAP = 1;

export function packAtlas(items: readonly AtlasItem[], maxSize = 2048): PackedAtlas {
  const sorted = [...items].sort((a, b) => b.height - a.height || b.width - a.width);
  const pages: Array<{ width: number; height: number }> = [];
  const placements = new Map<string, AtlasPlacement>();
  let page = -1;
  let x = 0;
  let y = 0;
  let shelf = 0;
  const newPage = () => {
    pages.push({ width: 0, height: 0 });
    page = pages.length - 1;
    x = 0;
    y = 0;
    shelf = 0;
  };
  for (const it of sorted) {
    if (it.width > maxSize || it.height > maxSize) {
      throw new Error(`Recorte ${it.key} (${it.width}×${it.height}) maior que a página do atlas.`);
    }
    if (page < 0) newPage();
    if (x + it.width > maxSize) {
      x = 0;
      y += shelf + GAP;
      shelf = 0;
    }
    if (y + it.height > maxSize) newPage();
    placements.set(it.key, { page, x, y });
    const p = pages[page]!;
    p.width = Math.max(p.width, x + it.width);
    p.height = Math.max(p.height, y + it.height);
    x += it.width + GAP;
    shelf = Math.max(shelf, it.height);
  }
  return { pages, placements };
}
