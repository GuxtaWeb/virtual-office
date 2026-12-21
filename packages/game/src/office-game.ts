import type Phaser from 'phaser';
import {
  AVATAR_SHEET_HEIGHT,
  AVATAR_SHEET_WIDTH,
  sampleMove,
  tileToScreen,
  type MoveState,
  type OfficeMapData,
  type Point,
} from '@vo/shared';
import { AVATAR_ORIGIN, frameKey, sheetFrames, walkFrame } from './avatar-frames';
import { DEPTH, overlayDepth, playerDepth } from './depth';
import { buildMapDrawList, tileMarkerShapes, zoneOverlayShapes, type Shape } from './draw-list';
import { boundsCenter, clampPoint, mapFloorBounds, pickTile, type Bounds } from './geometry';
import { drawShapes } from './shape-canvas';
import { SPEECH_DURATION_MS, formatSpeech } from './speech';
import type { GamePlayer, OfficeGame, OfficeGameOptions } from './types';

/**
 * Stub da Fase 1 do motor: sobe o Phaser, desenha pisos (losangos), paredes
 * (blocos) e móveis (caixas), posiciona os avatares por `sampleMove` a cada
 * frame e repassa cliques em tiles e avatares. O agente Motor substitui este
 * arquivo na Fase 2 mantendo a interface `OfficeGame`.
 *
 * O Phaser só é carregado dentro de `createOfficeGame` (`await import`), então
 * este módulo pode ser importado no servidor sem tocar em `window`.
 */

type PhaserLib = typeof Phaser;

const CAMERA_ZOOM = 2;
const BACKGROUND = '#12162a';
/** Arrastar mais que isto (px de tela) move a câmera em vez de clicar. */
const DRAG_THRESHOLD_PX = 6;
/** Distância dos pés até a base do rótulo de nome. */
const LABEL_OFFSET_Y = 50;
const BUBBLE_GAP_Y = 12;
const DISCONNECTED_ALPHA = 0.45;
/** Texto renderizado em 2x para ficar nítido com a câmera em zoom 2. */
const TEXT_RESOLUTION = 2;
const FONT_FAMILY = 'ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
/** Área clicável do avatar dentro do frame 32×64 (a silhueta, sem o vazio em volta). */
const PLAYER_HIT_AREA = { x: 7, y: 10, w: 18, h: 51 } as const;

const ZONES_TEXTURE = 'map:locked-zones';
const HOVER_TEXTURE = 'marker:hover';
const SELF_TEXTURE = 'marker:self';

function labelStyle(isSelf: boolean): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT_FAMILY,
    fontSize: '8px',
    color: '#f4f6ff',
    backgroundColor: isSelf ? 'rgba(21, 143, 129, 0.92)' : 'rgba(12, 15, 30, 0.78)',
    padding: { x: 3, y: 1 },
    resolution: TEXT_RESOLUTION,
  };
}

const BUBBLE_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: FONT_FAMILY,
  fontSize: '8px',
  color: '#1b1a26',
  backgroundColor: '#ffffff',
  padding: { x: 4, y: 3 },
  align: 'center',
  wordWrap: { width: 120, useAdvancedWrap: true },
  resolution: TEXT_RESOLUTION,
};

interface PlayerView {
  userId: string;
  move: MoveState;
  isSelf: boolean;
  sheet: HTMLCanvasElement;
  textureKey: string;
  frame: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  marker: Phaser.GameObjects.Image | null;
  bubble: { text: Phaser.GameObjects.Text; timer: Phaser.Time.TimerEvent } | null;
}

class PhaserOfficeGame implements OfficeGame {
  private readonly lib: PhaserLib;
  private readonly opts: OfficeGameOptions;
  private game: Phaser.Game | null = null;
  private scene: Phaser.Scene | null = null;
  private destroyed = false;

  private map: OfficeMapData | null = null;
  private mapImages: Phaser.GameObjects.Image[] = [];
  private zonesImage: Phaser.GameObjects.Image | null = null;
  private hover: Phaser.GameObjects.Image | null = null;
  private lockedZoneIds: readonly string[] = [];
  private readonly shapeTextures = new Map<string, { offsetX: number; offsetY: number }>();

  private readonly players = new Map<string, PlayerView>();
  private sheetSeq = 0;
  private clockOffset = 0;

  private bounds: Bounds | null = null;
  private cameraTarget: Point = { x: 0, y: 0 };
  private drag: { last: Point; active: boolean } | null = null;

  constructor(lib: PhaserLib, opts: OfficeGameOptions) {
    this.lib = lib;
    this.opts = opts;
  }

  // ---------------------------------------------------------------- ciclo de vida

  bindGame(game: Phaser.Game): void {
    this.game = game;
    if (this.destroyed) game.destroy(true);
  }

  /** Chamado no `create` da cena: a partir daqui os métodos públicos funcionam. */
  attach(scene: Phaser.Scene): void {
    this.scene = scene;
    const cam = scene.cameras.main;
    cam.setZoom(CAMERA_ZOOM);
    cam.setRoundPixels(true);

    this.ensureShapeTexture(HOVER_TEXTURE, tileMarkerShapes('hover'));
    this.ensureShapeTexture(SELF_TEXTURE, tileMarkerShapes('self'));
    this.hover = scene.add.image(0, 0, HOVER_TEXTURE).setDepth(DEPTH.marker).setVisible(false);

    scene.input.on('pointerdown', this.handlePointerDown, this);
    scene.input.on('pointermove', this.handlePointerMove, this);
    scene.input.on('pointerup', this.handlePointerUp, this);
    scene.input.on('gameout', this.hideHover, this);
    scene.scale.on('resize', this.handleResize, this);
    this.applyCamera();
  }

  /** Chamado no `update` da cena, uma vez por frame. */
  tick(): void {
    if (!this.scene) return;
    const now = this.now();
    for (const view of this.players.values()) this.updatePlayer(view, now);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.scene = null;
    this.map = null;
    this.hover = null;
    this.zonesImage = null;
    this.mapImages = [];
    this.players.clear();
    this.shapeTextures.clear();
    const game = this.game;
    this.game = null;
    // O Phaser destrói cenas, texturas e o canvas no próximo passo do loop.
    game?.destroy(true);
  }

  // ---------------------------------------------------------------- mapa

  setMap(map: OfficeMapData): void {
    const scene = this.scene;
    if (!scene) return;
    this.map = map;
    for (const img of this.mapImages) img.destroy();
    this.mapImages = [];

    // Texturas com a mesma chave têm as mesmas formas, então podem ser reaproveitadas entre mapas.
    const list = buildMapDrawList(map);
    for (const item of [...list.floor, ...list.items]) {
      this.ensureShapeTexture(item.textureKey, item.shapes);
      this.mapImages.push(
        this.placeShapeImage(
          scene.add.image(0, 0, item.textureKey),
          item.textureKey,
          item.origin,
        ).setDepth(item.depth),
      );
    }

    this.bounds = mapFloorBounds(map);
    this.cameraTarget = boundsCenter(this.bounds);
    this.redrawZones();
    this.applyCamera();
  }

  setLockedZones(ids: readonly string[]): void {
    this.lockedZoneIds = [...ids];
    this.redrawZones();
  }

  setClockOffset(ms: number): void {
    if (Number.isFinite(ms)) this.clockOffset = ms;
  }

  // ---------------------------------------------------------------- jogadores

  upsertPlayer(p: GamePlayer): void {
    const scene = this.scene;
    if (!scene) return;
    const isSelf = p.isSelf || p.userId === this.opts.selfUserId;
    const existing = this.players.get(p.userId);
    if (existing) {
      existing.move = p.move;
      existing.isSelf = isSelf;
      existing.label.setText(p.displayName).setStyle(labelStyle(isSelf));
      if (existing.sheet !== p.sheet) this.swapSheet(existing, p.sheet);
      this.syncMarker(existing);
      this.updatePlayer(existing, this.now());
      return;
    }

    const textureKey = this.addSheetTexture(p.sheet);
    const frame = frameKey('SE', 0);
    const sprite = scene.add
      .image(0, 0, textureKey, frame)
      .setOrigin(AVATAR_ORIGIN.x, AVATAR_ORIGIN.y);
    const hitArea = new this.lib.Geom.Rectangle(
      PLAYER_HIT_AREA.x,
      PLAYER_HIT_AREA.y,
      PLAYER_HIT_AREA.w,
      PLAYER_HIT_AREA.h,
    );
    sprite.setInteractive(hitArea, this.lib.Geom.Rectangle.Contains);
    sprite.setData('userId', p.userId);
    const label = scene.add.text(0, 0, p.displayName, labelStyle(isSelf)).setOrigin(0.5, 1);

    const view: PlayerView = {
      userId: p.userId,
      move: p.move,
      isSelf,
      sheet: p.sheet,
      textureKey,
      frame,
      sprite,
      label,
      marker: null,
      bubble: null,
    };
    this.players.set(p.userId, view);
    this.syncMarker(view);
    this.updatePlayer(view, this.now());
  }

  removePlayer(userId: string): void {
    const view = this.players.get(userId);
    if (!view) return;
    this.players.delete(userId);
    this.clearBubble(view);
    view.marker?.destroy();
    view.label.destroy();
    view.sprite.destroy();
    this.scene?.textures.remove(view.textureKey);
  }

  setPlayerMove(userId: string, move: MoveState): void {
    const view = this.players.get(userId);
    if (view) view.move = move;
  }

  setPlayerSheet(userId: string, sheet: HTMLCanvasElement): void {
    const view = this.players.get(userId);
    if (view && view.sheet !== sheet) this.swapSheet(view, sheet);
  }

  setPlayerConnected(userId: string, connected: boolean): void {
    const view = this.players.get(userId);
    if (!view) return;
    const alpha = connected ? 1 : DISCONNECTED_ALPHA;
    view.sprite.setAlpha(alpha);
    view.label.setAlpha(alpha);
  }

  showSpeech(userId: string, text: string): void {
    const scene = this.scene;
    const view = this.players.get(userId);
    if (!scene || !view) return;
    const content = formatSpeech(text);
    if (!content) return;
    this.clearBubble(view);
    const bubbleText = scene.add.text(0, 0, content, BUBBLE_STYLE).setOrigin(0.5, 1);
    const timer = scene.time.delayedCall(SPEECH_DURATION_MS, () => {
      if (view.bubble?.text === bubbleText) view.bubble = null;
      bubbleText.destroy();
    });
    view.bubble = { text: bubbleText, timer };
    this.updatePlayer(view, this.now());
  }

  getPlayerPosition(userId: string): Point | null {
    const view = this.players.get(userId);
    if (!view || this.destroyed) return null;
    const { position } = sampleMove(view.move, this.now());
    return { x: position.x, y: position.y };
  }

  // ---------------------------------------------------------------- internos

  private now(): number {
    return Date.now() + this.clockOffset;
  }

  private updatePlayer(view: PlayerView, now: number): void {
    const sample = sampleMove(view.move, now);
    const pos = tileToScreen(sample.position);
    view.sprite.setPosition(pos.x, pos.y).setDepth(playerDepth(sample.position));
    const frame = frameKey(sample.direction, walkFrame(sample, now - view.move.startedAt));
    if (frame !== view.frame) {
      view.sprite.setFrame(frame);
      view.frame = frame;
    }
    const top = overlayDepth(sample.position);
    view.label.setPosition(pos.x, pos.y - LABEL_OFFSET_Y).setDepth(top);
    if (view.marker) this.placeShapeImage(view.marker, SELF_TEXTURE, pos);
    view.bubble?.text.setPosition(pos.x, pos.y - LABEL_OFFSET_Y - BUBBLE_GAP_Y).setDepth(top + 0.5);
  }

  private addSheetTexture(sheet: HTMLCanvasElement): string {
    const scene = this.scene!;
    if (sheet.width < AVATAR_SHEET_WIDTH || sheet.height < AVATAR_SHEET_HEIGHT) {
      throw new Error(
        `Spritesheet de avatar com ${sheet.width}×${sheet.height}; o layout AVATAR_SHEET pede ${AVATAR_SHEET_WIDTH}×${AVATAR_SHEET_HEIGHT}.`,
      );
    }
    const key = `avatar:${++this.sheetSeq}`;
    const texture = scene.textures.addCanvas(key, sheet);
    if (!texture) throw new Error(`Não foi possível registrar a textura ${key}.`);
    for (const f of sheetFrames()) texture.add(f.key, 0, f.x, f.y, f.w, f.h);
    return key;
  }

  private swapSheet(view: PlayerView, sheet: HTMLCanvasElement): void {
    const key = this.addSheetTexture(sheet);
    view.sprite.setTexture(key, view.frame);
    this.scene?.textures.remove(view.textureKey);
    view.textureKey = key;
    view.sheet = sheet;
  }

  private syncMarker(view: PlayerView): void {
    if (view.isSelf && !view.marker && this.scene) {
      view.marker = this.scene.add.image(0, 0, SELF_TEXTURE).setDepth(DEPTH.marker);
    } else if (!view.isSelf && view.marker) {
      view.marker.destroy();
      view.marker = null;
    }
  }

  private clearBubble(view: PlayerView): void {
    if (!view.bubble) return;
    view.bubble.timer.remove(false);
    view.bubble.text.destroy();
    view.bubble = null;
  }

  private redrawZones(): void {
    const scene = this.scene;
    if (!scene) return;
    this.zonesImage?.destroy();
    this.zonesImage = null;
    this.removeTexture(ZONES_TEXTURE);
    if (!this.map) return;
    const shapes = zoneOverlayShapes(this.map, this.lockedZoneIds);
    if (shapes.length === 0) return;
    this.ensureShapeTexture(ZONES_TEXTURE, shapes);
    this.zonesImage = this.placeShapeImage(scene.add.image(0, 0, ZONES_TEXTURE), ZONES_TEXTURE, {
      x: 0,
      y: 0,
    }).setDepth(DEPTH.zoneOverlay);
  }

  /** Gera (uma vez) a textura de canvas de um conjunto de formas. */
  private ensureShapeTexture(key: string, shapes: readonly Shape[]): void {
    const scene = this.scene;
    if (!scene || this.shapeTextures.has(key)) return;
    const { canvas, offsetX, offsetY } = drawShapes(shapes);
    if (scene.textures.exists(key)) scene.textures.remove(key);
    scene.textures.addCanvas(key, canvas);
    this.shapeTextures.set(key, { offsetX, offsetY });
  }

  private removeTexture(key: string): void {
    this.shapeTextures.delete(key);
    if (this.scene?.textures.exists(key)) this.scene.textures.remove(key);
  }

  /** Posiciona uma imagem de formas para que a origem das formas caia em `at`. */
  private placeShapeImage(
    img: Phaser.GameObjects.Image,
    key: string,
    at: Point,
  ): Phaser.GameObjects.Image {
    const offset = this.shapeTextures.get(key) ?? { offsetX: 0, offsetY: 0 };
    return img.setOrigin(0, 0).setPosition(at.x + offset.offsetX, at.y + offset.offsetY);
  }

  private applyCamera(): void {
    this.scene?.cameras.main.centerOn(this.cameraTarget.x, this.cameraTarget.y);
  }

  private hideHover(): void {
    this.hover?.setVisible(false);
  }

  private updateHover(pointer: Phaser.Input.Pointer): void {
    const map = this.map;
    if (!this.hover || !map) return;
    const tile = pickTile(map, { x: pointer.worldX, y: pointer.worldY });
    if (!tile || map.floor[tile.y * map.width + tile.x] == null) {
      this.hideHover();
      return;
    }
    this.placeShapeImage(this.hover, HOVER_TEXTURE, tileToScreen(tile)).setVisible(true);
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.scene?.cameras.main.setSize(gameSize.width, gameSize.height);
    this.applyCamera();
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    this.drag = { last: { x: pointer.x, y: pointer.y }, active: false };
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    const drag = this.drag;
    if (drag && pointer.isDown && this.scene) {
      if (
        !drag.active &&
        Math.hypot(pointer.x - pointer.downX, pointer.y - pointer.downY) > DRAG_THRESHOLD_PX
      ) {
        drag.active = true;
        this.hideHover();
      }
      if (drag.active) {
        const zoom = this.scene.cameras.main.zoom;
        const next = {
          x: this.cameraTarget.x - (pointer.x - drag.last.x) / zoom,
          y: this.cameraTarget.y - (pointer.y - drag.last.y) / zoom,
        };
        this.cameraTarget = this.bounds ? clampPoint(next, this.bounds) : next;
        this.applyCamera();
      }
      drag.last = { x: pointer.x, y: pointer.y };
      if (drag.active) return;
    }
    this.updateHover(pointer);
  }

  private handlePointerUp(
    pointer: Phaser.Input.Pointer,
    over: Phaser.GameObjects.GameObject[],
  ): void {
    const dragged = this.drag?.active ?? false;
    this.drag = null;
    if (dragged || pointer.button !== 0) return;

    const hit = over.find((o) => typeof o.getData('userId') === 'string');
    const userId = hit ? (hit.getData('userId') as string) : null;
    try {
      if (userId && this.opts.onPlayerClick) {
        this.opts.onPlayerClick(userId);
        return;
      }
      if (!this.map) return;
      const tile = pickTile(this.map, { x: pointer.worldX, y: pointer.worldY });
      if (tile) this.opts.onTileClick?.(tile);
    } catch (err) {
      // Um erro no callback de quem usa o jogo não pode travar o loop de input do Phaser.
      console.error('[@vo/game] erro no callback de clique', err);
    }
  }
}

async function loadPhaser(): Promise<PhaserLib> {
  // O pacote `phaser` é UMD/CJS (`default`) no navegador e ESM sem `default` em outros bundlers.
  const mod = (await import('phaser')) as PhaserLib & { default?: PhaserLib };
  return mod.default ?? mod;
}

/**
 * Sobe o Phaser dentro de `opts.parent` e resolve quando a cena está pronta.
 * Só roda no navegador: chame dentro de `useEffect` e destrua no cleanup.
 */
export async function createOfficeGame(opts: OfficeGameOptions): Promise<OfficeGame> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('createOfficeGame só roda no navegador.');
  }
  const lib = await loadPhaser();
  return new Promise<OfficeGame>((resolve, reject) => {
    const office = new PhaserOfficeGame(lib, opts);
    const config: Phaser.Types.Core.GameConfig = {
      type: lib.AUTO,
      parent: opts.parent,
      backgroundColor: BACKGROUND,
      pixelArt: true,
      banner: false,
      audio: { noAudio: true },
      scale: {
        mode: lib.Scale.RESIZE,
        autoCenter: lib.Scale.NO_CENTER,
        width: Math.max(1, opts.parent.clientWidth),
        height: Math.max(1, opts.parent.clientHeight),
        expandParent: false,
      },
      scene: {
        key: 'office',
        create(this: Phaser.Scene) {
          try {
            office.attach(this);
            resolve(office);
          } catch (err) {
            office.destroy();
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        },
        update() {
          office.tick();
        },
      },
    };
    try {
      office.bindGame(new lib.Game(config));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
