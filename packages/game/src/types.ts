import type { MoveState, OfficeMapData, Point, TilePos } from '@vo/shared';

/** Contrato do motor do escritório. O agente Motor substitui o stub mantendo esta interface. */

export interface OfficeGameOptions {
  /** Elemento que recebe o `<canvas>`. Precisa ter largura e altura definidas pelo CSS. */
  parent: HTMLElement;
  selfUserId: string;
  /** Clique num tile dentro do mapa. */
  onTileClick?(t: TilePos): void;
  /** Clique num avatar. Quando ausente, o clique vale para o tile embaixo. */
  onPlayerClick?(userId: string): void;
}

export interface GamePlayer {
  userId: string;
  displayName: string;
  /** Spritesheet no layout `AVATAR_SHEET` (ver `renderAvatarSheet` de `@vo/avatar`). */
  sheet: HTMLCanvasElement;
  move: MoveState;
  isSelf: boolean;
}

/** `on`: microfone ligado, em silêncio. Não tem sinal: é o estado mais comum de quem conversa. */
export type PlayerVoice = 'muted' | 'on' | 'speaking';

export interface OfficeGame {
  setMap(map: OfficeMapData): void;
  /** `serverTime − Date.now()`: as posições são calculadas no relógio do servidor. */
  setClockOffset(ms: number): void;
  upsertPlayer(p: GamePlayer): void;
  removePlayer(userId: string): void;
  setPlayerMove(userId: string, move: MoveState): void;
  setPlayerSheet(userId: string, sheet: HTMLCanvasElement): void;
  setPlayerConnected(userId: string, connected: boolean): void;
  /** Sinal ao lado do nome: quem fala agora e quem está com o microfone desligado. */
  setPlayerVoice(userId: string, voice: PlayerVoice): void;
  showSpeech(userId: string, text: string): void;
  setLockedZones(ids: readonly string[]): void;
  /**
   * Para de desenhar enquanto algo cobre o canvas. As mudanças continuam valendo, e o desenho volta
   * no lugar certo. Os balões somem: quem voltasse veria falas antigas como se fossem de agora.
   */
  setPaused(paused: boolean): void;
  /** Posição contínua (em tiles) agora, ou `null` se o jogador não existe. */
  getPlayerPosition(userId: string): Point | null;
  /** Destrói o Phaser e remove o canvas. Pode ser chamado mais de uma vez. */
  destroy(): void;
}
