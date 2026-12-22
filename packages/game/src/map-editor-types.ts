import type { FurnitureInstance, OfficeMapData, TilePos } from '@vo/shared';

/**
 * Contrato do motor do editor de mapas. Ele desenha o mapa e conta o que o ponteiro fez; as
 * ferramentas, as regras e o desfazer são de quem usa.
 */

export interface MapPointerEvent {
  /**
   * `down`, `move` e `up` com o botão principal; sem botão apertado, `move` é só o ponteiro
   * passando. `cancel`: o gesto acabou sem valer (o sistema tomou o ponteiro).
   */
  phase: 'down' | 'move' | 'up' | 'cancel';
  /** Tile sob o ponteiro, ou `null` fora do mapa. */
  tile: TilePos | null;
  /** Tiles do mapa por onde o ponteiro passou desde o aviso anterior, na ordem e sem buracos. */
  path: TilePos[];
  /** Móvel desenhado sob o ponteiro. */
  furnitureId: string | null;
  shiftKey: boolean;
}

export interface MapEditorGameOptions {
  /** Elemento que recebe o `<canvas>`. Precisa ter largura e altura definidas pelo CSS. */
  parent: HTMLElement;
  map: OfficeMapData;
  /** Quem está neste tile aparece no meio da tela, como no jogo. */
  center: TilePos;
  onPointer?(event: MapPointerEvent): void;
  onZoomChange?(zoom: number): void;
}

/** Como o mapa aparece e responde com a ferramenta atual. */
export interface MapEditorTool {
  /** Paredes e móveis translúcidos, para ver e pintar o chão atrás deles. */
  seeThrough: boolean;
  /** O ponteiro aponta para a parede desenhada sob ele, e não para o chão atrás dela. */
  pickWalls: boolean;
  /** Cor do tile sob o ponteiro (`0xRRGGBB`), ou `null` para não marcar. */
  cursor: number | null;
}

export interface EditorZone {
  id: string;
  name: string;
  /** `0xRRGGBB`. */
  color: number;
  /** Índices de tile (`y * width + x`). */
  tiles: readonly number[];
}

/** Móvel que segue o ponteiro, antes de ser posto. */
export interface FurnitureGhost extends Omit<FurnitureInstance, 'id'> {
  /** Verde onde cabe, vermelho onde não. */
  fits: boolean;
  /** Móvel que está sendo arrastado: fica apagado no lugar de origem. */
  movingId: string | null;
}

export interface MapEditorGame {
  /** Redesenha só o que mudou desde o mapa anterior. */
  setMap(map: OfficeMapData): void;
  setTool(tool: MapEditorTool): void;
  /** Salas coloridas sobre o piso, com os nomes. */
  setZones(zones: readonly EditorZone[]): void;
  setGhost(ghost: FurnitureGhost | null): void;
  setSelection(furnitureId: string | null): void;
  /** 1 ou 2. */
  setZoom(zoom: number): void;
  /** Destrói o Phaser e remove o canvas. Pode ser chamado mais de uma vez. */
  destroy(): void;
}
