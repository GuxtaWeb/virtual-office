import type Phaser from 'phaser';
import {
  AVATAR_SHEET_HEIGHT,
  AVATAR_SHEET_WIDTH,
  nextAnchor,
  sampleMove,
  tileToScreen,
  type MoveState,
  type OfficeMapData,
  type Point,
  type TilePos,
} from '@vo/shared';
import { packAtlas } from './atlas';
import { AVATAR_ORIGIN, frameKey, sheetFrames, walkFrame } from './avatar-frames';
import { pixelsToCanvas } from './canvas';
import {
  DEFAULT_ZOOM,
  RepeatGate,
  WheelZoom,
  clampCenter,
  followStep,
  keyDirection,
  neighborTile,
  occlusionCoverage,
  releaseFocus,
  shouldHandleKey,
} from './controls';
import { DEPTH, overlayDepth, playerDepth } from './depth';
import {
  ZONE_LOCKED_FRAME,
  buildFloorAtlas,
  renderTileMarker,
  type TileMarkerKind,
} from './floor-art';
import { SpritePicker, pickAt, routeClick, type PickResult, type PlayerHitBox } from './picking';
import { buildScenePlan, type ScenePlan } from './scene-plan';
import { SPEECH_DURATION_MS, formatSpeech } from './speech';
import type { GamePlayer, OfficeGame, OfficeGameOptions } from './types';

/**
 * Adaptador do Phaser 3.90. A arte e as regras ficam nos módulos puros (plano
 * da cena, hit test, câmera, teclado); aqui elas viram objetos do Phaser.
 *
 * Duas câmeras: a principal (zoom 1x ou 2x) desenha o mundo; a de interface
 * (sempre 1x) desenha nomes e balões, legíveis em qualquer zoom.
 *
 * O Phaser só é carregado dentro de `createOfficeGame` (`await import`), então
 * este módulo pode ser importado no servidor sem tocar em `window`.
 */

type PhaserLib = typeof Phaser;

const BACKGROUND = '#12162a';
/** Arrastar mais que isto (px de tela) move a câmera em vez de clicar. */
const DRAG_THRESHOLD_PX = 6;
const DISCONNECTED_ALPHA = 0.45;
/** Opacidade de parede ou móvel alto que esconde o próprio avatar. */
const FADED_ALPHA = 0.32;
const FADE_MIN_COVERAGE = 0.05;
/** Fração por ms do caminho até a opacidade-alvo. */
const FADE_RATE = 1 / 140;
/** Distância (px de mundo) dos pés até a base do nome. */
const LABEL_ABOVE_FEET = 54;
const BLOCKED_FLASH_MS = 350;
/** O centro da câmera fica um pouco acima dos pés, no meio do corpo. */
const FOLLOW_OFFSET_Y = -24;
const FONT_FAMILY = 'ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif';
/** Corpo do avatar em relação aos pés, para medir a oclusão. */
const BODY = { left: -8, right: 8, top: -48, bottom: 0 } as const;

const FLOOR_TEXTURE = 'floor-atlas';
const MARKER_TEXTURE: Record<TileMarkerKind, string> = {
  hover: 'marker:hover',
  self: 'marker:self',
  blocked: 'marker:blocked',
};

function labelStyle(isSelf: boolean): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT_FAMILY,
    fontSize: '11px',
    color: '#f4f6ff',
    backgroundColor: isSelf ? 'rgba(21, 143, 129, 0.92)' : 'rgba(12, 15, 30, 0.8)',
    padding: { x: 4, y: 2 },
  };
}

const BUBBLE_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: FONT_FAMILY,
  fontSize: '12px',
  color: '#1b1a26',
  align: 'center',
  wordWrap: { width: 180, useAdvancedWrap: true },
};

interface Bubble {
  box: Phaser.GameObjects.Container;
  timer: Phaser.Time.TimerEvent;
}

interface PlayerView {
  userId: string;
  move: MoveState;
  isSelf: boolean;
  connected: boolean;
  sheet: HTMLCanvasElement;
  textureKey: string;
  frame: string;
  sprite: Phaser.GameObjects.Image;
  label: Phaser.GameObjects.Text;
  bubble: Bubble | null;
  depth: number;
}

class PhaserOfficeGame implements OfficeGame {
  private readonly opts: OfficeGameOptions;
  private game: Phaser.Game | null = null;
  private scene: Phaser.Scene | null = null;
  private uiCam: Phaser.Cameras.Scene2D.Camera | null = null;
  private destroyed = false;

  private map: OfficeMapData | null = null;
  private plan: ScenePlan | null = null;
  private picker: SpritePicker | null = null;
  private floor: Phaser.GameObjects.Blitter | null = null;
  private zones: Phaser.GameObjects.Blitter | null = null;
  private statics: Phaser.GameObjects.Image[] = [];
  private staticTextures: string[] = [];
  private staticGen = 0;
  /** Opacidade atual de cada recorte (oclusão do próprio avatar). */
  private fade: Float32Array = new Float32Array(0);
  private readonly fading = new Set<number>();
  /** Recortes que podem esmaecer, por tile. */
  private readonly fadeableByTile = new Map<number, number[]>();
  private lockedZoneIds: readonly string[] = [];

  private hover: Phaser.GameObjects.Image | null = null;
  private selfMarker: Phaser.GameObjects.Image | null = null;
  private blocked: Phaser.GameObjects.Image | null = null;
  private blockedUntil = 0;

  private readonly players = new Map<string, PlayerView>();
  private sheetSeq = 0;
  private clockOffset = 0;

  private zoom: number = DEFAULT_ZOOM;
  private readonly wheel = new WheelZoom();
  private center: Point = { x: 0, y: 0 };
  private follow = true;
  private drag: { last: Point; active: boolean } | null = null;
  private pointer: Point | null = null;
  private readonly keyGate = new RepeatGate();

  constructor(opts: OfficeGameOptions) {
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
    cam.setZoom(this.zoom);
    cam.setRoundPixels(true);
    this.uiCam = scene.cameras.add(0, 0, cam.width, cam.height, false, 'ui');
    this.uiCam.setRoundPixels(true);

    const floorAtlas = buildFloorAtlas();
    const tex = scene.textures.addCanvas(FLOOR_TEXTURE, pixelsToCanvas(floorAtlas.pixels));
    if (!tex) throw new Error('Não foi possível registrar a textura do piso.');
    for (const f of floorAtlas.frames) tex.add(f.name, 0, f.x, f.y, f.w, f.h);
    for (const kind of Object.keys(MARKER_TEXTURE) as TileMarkerKind[]) {
      scene.textures.addCanvas(MARKER_TEXTURE[kind], pixelsToCanvas(renderTileMarker(kind)));
    }

    this.floor = this.world(scene.add.blitter(0, 0, FLOOR_TEXTURE).setDepth(DEPTH.floor));
    this.zones = this.world(scene.add.blitter(0, 0, FLOOR_TEXTURE).setDepth(DEPTH.zoneOverlay));
    this.hover = this.world(this.marker('hover'));
    this.selfMarker = this.world(this.marker('self'));
    this.blocked = this.world(this.marker('blocked'));

    scene.input.on('pointerdown', this.handlePointerDown, this);
    scene.input.on('pointermove', this.handlePointerMove, this);
    scene.input.on('pointerup', this.handlePointerUp, this);
    scene.input.on('gameout', this.handlePointerOut, this);
    scene.input.on('wheel', this.handleWheel, this);
    scene.scale.on('resize', this.handleResize, this);
    window.addEventListener('keydown', this.handleKeyDown);
    this.applyCamera();
  }

  /** Chamado no `update` da cena, uma vez por frame. */
  tick(deltaMs: number): void {
    if (!this.scene) return;
    const now = this.now();
    for (const view of this.players.values()) this.updatePlayer(view, now);
    const self = this.selfView();
    if (self && this.follow) {
      const target = { x: self.sprite.x, y: self.sprite.y + FOLLOW_OFFSET_Y };
      this.center = followStep(this.center, target, deltaMs);
    }
    this.applyCamera();
    this.updateFades(self, deltaMs);
    this.updateOverlays();
    this.updateHover();
    if (this.blocked?.visible && performance.now() > this.blockedUntil) {
      this.blocked.setVisible(false);
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this.handleKeyDown);
    this.scene = null;
    this.uiCam = null;
    this.map = null;
    this.plan = null;
    this.picker = null;
    this.floor = null;
    this.zones = null;
    this.statics = [];
    this.staticTextures = [];
    this.fading.clear();
    this.fadeableByTile.clear();
    this.hover = null;
    this.selfMarker = null;
    this.blocked = null;
    this.players.clear();
    const game = this.game;
    this.game = null;
    // O Phaser destrói cenas, texturas e o canvas no próximo passo do loop.
    game?.destroy(true);
  }

  // ---------------------------------------------------------------- mapa

  setMap(map: OfficeMapData): void {
    const scene = this.scene;
    if (!scene || !this.floor) return;
    const plan = buildScenePlan(map);
    this.map = map;
    this.plan = plan;
    this.picker = new SpritePicker(plan.sprites, plan.frames);

    this.floor.clear();
    for (const b of plan.floor) this.floor.create(b.x, b.y, b.frame);

    for (const img of this.statics) img.destroy();
    for (const key of this.staticTextures) scene.textures.remove(key);
    this.statics = [];
    this.staticTextures = [];

    // Arte estática em poucas páginas de atlas: menos trocas de textura por frame.
    const atlas = packAtlas(
      [...plan.frames.entries()].map(([key, p]) => ({
        key,
        width: Math.max(1, p.width),
        height: Math.max(1, p.height),
      })),
      2048,
    );
    const gen = ++this.staticGen;
    const pages = atlas.pages.map((page, i) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, page.width);
      canvas.height = Math.max(1, page.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D indisponível.');
      return { key: `static:${gen}:${i}`, canvas, ctx };
    });
    for (const [frame, p] of plan.frames) {
      const at = atlas.placements.get(frame)!;
      if (p.width === 0 || p.height === 0) continue;
      const image = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
      pages[at.page]!.ctx.putImageData(image, at.x, at.y);
    }
    const textures = pages.map((pg) => {
      const t = scene.textures.addCanvas(pg.key, pg.canvas);
      if (!t) throw new Error(`Não foi possível registrar a textura ${pg.key}.`);
      this.staticTextures.push(pg.key);
      return t;
    });
    for (const [frame, p] of plan.frames) {
      const at = atlas.placements.get(frame)!;
      textures[at.page]!.add(frame, 0, at.x, at.y, Math.max(1, p.width), Math.max(1, p.height));
    }

    this.fade = new Float32Array(plan.sprites.length).fill(1);
    this.fading.clear();
    this.fadeableByTile.clear();
    plan.sprites.forEach((s, i) => {
      const at = atlas.placements.get(s.frame)!;
      const img = scene.add
        .image(s.x, s.y, pages[at.page]!.key, s.frame)
        .setOrigin(0, 0)
        .setDepth(s.depth);
      this.statics.push(this.world(img));
      if (s.fadeable) {
        const key = s.tile.y * plan.width + s.tile.x;
        const list = this.fadeableByTile.get(key);
        if (list) list.push(i);
        else this.fadeableByTile.set(key, [i]);
      }
    });

    this.redrawZones();
    if (!this.selfView()) {
      const b = plan.bounds;
      this.center = { x: Math.round((b.minX + b.maxX) / 2), y: Math.round((b.minY + b.maxY) / 2) };
    }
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
      if (isSelf && existing.move !== p.move) this.follow = true;
      existing.move = p.move;
      existing.isSelf = isSelf;
      existing.label.setText(p.displayName).setStyle(labelStyle(isSelf));
      if (existing.sheet !== p.sheet) this.swapSheet(existing, p.sheet);
      if (!isSelf) this.selfMarker?.setVisible(this.selfView() !== null);
      this.updatePlayer(existing, this.now());
      return;
    }

    const textureKey = this.addSheetTexture(p.sheet);
    const frame = frameKey('SE', 0);
    const sprite = this.world(
      scene.add.image(0, 0, textureKey, frame).setOrigin(AVATAR_ORIGIN.x, AVATAR_ORIGIN.y),
    );
    const label = this.ui(
      scene.add.text(0, 0, p.displayName, labelStyle(isSelf)).setOrigin(0.5, 1),
    );
    const view: PlayerView = {
      userId: p.userId,
      move: p.move,
      isSelf,
      connected: true,
      sheet: p.sheet,
      textureKey,
      frame,
      sprite,
      label,
      bubble: null,
      depth: Number.NaN,
    };
    this.players.set(p.userId, view);
    this.updatePlayer(view, this.now());
    if (isSelf) {
      // Primeira aparição do próprio avatar: a câmera vai direto até ele.
      this.follow = true;
      this.center = { x: sprite.x, y: sprite.y + FOLLOW_OFFSET_Y };
      this.applyCamera();
    }
    this.updateOverlays();
  }

  removePlayer(userId: string): void {
    const view = this.players.get(userId);
    if (!view) return;
    this.players.delete(userId);
    this.clearBubble(view);
    view.label.destroy();
    view.sprite.destroy();
    this.scene?.textures.remove(view.textureKey);
    if (view.isSelf && !this.selfView()) this.selfMarker?.setVisible(false);
  }

  setPlayerMove(userId: string, move: MoveState): void {
    const view = this.players.get(userId);
    if (!view) return;
    view.move = move;
    if (view.isSelf) this.follow = true;
  }

  setPlayerSheet(userId: string, sheet: HTMLCanvasElement): void {
    const view = this.players.get(userId);
    if (view && view.sheet !== sheet) this.swapSheet(view, sheet);
  }

  setPlayerConnected(userId: string, connected: boolean): void {
    const view = this.players.get(userId);
    if (!view) return;
    view.connected = connected;
    const alpha = connected ? 1 : DISCONNECTED_ALPHA;
    view.sprite.setAlpha(alpha);
    view.label.setAlpha(alpha);
    view.bubble?.box.setAlpha(alpha);
  }

  showSpeech(userId: string, text: string): void {
    const scene = this.scene;
    const view = this.players.get(userId);
    if (!scene || !view) return;
    const content = formatSpeech(text);
    if (!content) return;
    this.clearBubble(view);

    // Phaser Text desenha o texto como texto (fillText no canvas), nunca como HTML.
    const body = scene.add.text(0, 0, content, BUBBLE_STYLE).setOrigin(0.5, 1);
    const padX = 7;
    const padY = 5;
    const tail = 6;
    const w = Math.ceil(body.width) + padX * 2;
    const h = Math.ceil(body.height) + padY * 2;
    body.setPosition(0, -tail - padY);
    const g = scene.add.graphics();
    g.fillStyle(0xffffff, 0.97);
    g.lineStyle(1, 0x1b1d26, 0.55);
    g.fillRoundedRect(-w / 2, -tail - h, w, h, 6);
    g.strokeRoundedRect(-w / 2 + 0.5, -tail - h + 0.5, w - 1, h - 1, 6);
    g.fillTriangle(-5, -tail - 0.5, 5, -tail - 0.5, 0, 0);
    const box = this.ui(scene.add.container(0, 0, [g, body]));
    box.setAlpha(view.connected ? 1 : DISCONNECTED_ALPHA).setDepth(view.label.depth + 0.5);
    const timer = scene.time.delayedCall(SPEECH_DURATION_MS, () => {
      if (view.bubble?.box === box) view.bubble = null;
      box.destroy();
    });
    view.bubble = { box, timer };
    this.updateOverlays();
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

  /** Objeto do mundo: a câmera de interface não o desenha. */
  private world<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiCam?.ignore(obj);
    return obj;
  }

  /** Objeto de interface: a câmera do mundo não o desenha. */
  private ui<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.scene?.cameras.main.ignore(obj);
    return obj;
  }

  private marker(kind: TileMarkerKind): Phaser.GameObjects.Image {
    return this.scene!.add.image(0, 0, MARKER_TEXTURE[kind])
      .setDepth(DEPTH.marker)
      .setVisible(false);
  }

  private selfView(): PlayerView | null {
    for (const v of this.players.values()) if (v.isSelf) return v;
    return null;
  }

  private updatePlayer(view: PlayerView, now: number): void {
    const sample = sampleMove(view.move, now);
    let direction = sample.direction;
    const plan = this.plan;
    if (!sample.moving && plan) {
      // Parado num assento: olha para onde o assento olha.
      const tx = Math.round(sample.position.x);
      const ty = Math.round(sample.position.y);
      if (tx >= 0 && ty >= 0 && tx < plan.width && ty < plan.height) {
        direction = plan.seats.get(ty * plan.width + tx) ?? direction;
      }
    }
    const pos = tileToScreen(sample.position);
    const x = Math.round(pos.x);
    const y = Math.round(pos.y);
    if (view.sprite.x !== x || view.sprite.y !== y) view.sprite.setPosition(x, y);
    // `setDepth` reordena a lista de desenho: só quando muda.
    const depth = playerDepth(sample.position);
    if (view.depth !== depth) {
      view.depth = depth;
      view.sprite.setDepth(depth);
      view.label.setDepth(overlayDepth(sample.position));
      view.bubble?.box.setDepth(overlayDepth(sample.position) + 0.5);
    }
    const frame = frameKey(direction, walkFrame(sample, now - view.move.startedAt));
    if (frame !== view.frame) {
      view.sprite.setFrame(frame);
      view.frame = frame;
    }
    if (view.isSelf) this.selfMarker?.setPosition(x, y).setVisible(true);
  }

  /** Mundo → tela, com o mesmo centro e zoom aplicados à câmera principal. */
  private toScreen(p: Point): Point {
    const cam = this.scene!.cameras.main;
    return {
      x: Math.round((p.x - Math.round(this.center.x)) * this.zoom + cam.width / 2),
      y: Math.round((p.y - Math.round(this.center.y)) * this.zoom + cam.height / 2),
    };
  }

  private updateOverlays(): void {
    if (!this.scene) return;
    for (const view of this.players.values()) {
      const s = this.toScreen({ x: view.sprite.x, y: view.sprite.y - LABEL_ABOVE_FEET });
      if (view.label.x !== s.x || view.label.y !== s.y) view.label.setPosition(s.x, s.y);
      view.bubble?.box.setPosition(s.x, Math.round(s.y - view.label.height - 3));
    }
  }

  private updateFades(self: PlayerView | null, deltaMs: number): void {
    const plan = this.plan;
    if (!plan) return;
    const targets = new Set<number>();
    if (self) {
      const pos = sampleMove(self.move, this.now()).position;
      const bx = Math.floor(pos.x);
      const by = Math.floor(pos.y);
      const feet = { x: self.sprite.x, y: self.sprite.y };
      // Só tiles à frente (x e y maiores) podem esconder o avatar.
      for (let dy = 0; dy <= 4; dy++) {
        for (let dx = 0; dx <= 4; dx++) {
          const tx = bx + dx;
          const ty = by + dy;
          if (tx >= plan.width || ty >= plan.height) continue;
          for (const i of this.fadeableByTile.get(ty * plan.width + tx) ?? []) {
            const s = plan.sprites[i]!;
            if (s.depth <= self.depth) continue;
            const cover = occlusionCoverage(plan.frames.get(s.frame)!, s.x, s.y, feet, BODY);
            if (cover >= FADE_MIN_COVERAGE) targets.add(i);
          }
        }
      }
    }
    for (const i of targets) this.fading.add(i);
    const step = Math.min(1, deltaMs * FADE_RATE);
    for (const i of [...this.fading]) {
      const target = targets.has(i) ? FADED_ALPHA : 1;
      const cur = this.fade[i]!;
      const next = Math.abs(target - cur) < 0.02 ? target : cur + (target - cur) * step;
      if (next !== cur) {
        this.fade[i] = next;
        this.statics[i]?.setAlpha(next);
      }
      if (next === 1 && target === 1) this.fading.delete(i);
    }
  }

  private pick(screen: Point): PickResult {
    const map = this.map;
    const picker = this.picker;
    const scene = this.scene;
    if (!map || !picker || !scene) return null;
    const world = scene.cameras.main.getWorldPoint(screen.x, screen.y);
    const players: PlayerHitBox[] = [];
    if (this.opts.onPlayerClick) {
      for (const v of this.players.values()) {
        players.push({ userId: v.userId, x: v.sprite.x, y: v.sprite.y, depth: v.depth });
      }
    }
    return pickAt({
      picker,
      map,
      world: { x: world.x, y: world.y },
      players,
      isFaded: (i) => this.fade[i]! < 0.9,
    });
  }

  private isWalkable(t: TilePos): boolean {
    const plan = this.plan;
    if (!plan || t.x < 0 || t.y < 0 || t.x >= plan.width || t.y >= plan.height) return false;
    return plan.walkable[t.y * plan.width + t.x] === 1;
  }

  private showMarker(img: Phaser.GameObjects.Image | null, t: TilePos): void {
    if (!img) return;
    const c = tileToScreen(t);
    img.setPosition(c.x, c.y).setVisible(true);
  }

  private updateHover(): void {
    if (!this.hover) return;
    if (!this.pointer || this.drag?.active) {
      this.hover.setVisible(false);
      return;
    }
    const hit = this.pick(this.pointer);
    if (hit?.kind === 'tile' && this.isWalkable(hit.tile)) this.showMarker(this.hover, hit.tile);
    else this.hover.setVisible(false);
  }

  private flashBlocked(t: TilePos): void {
    this.showMarker(this.blocked, t);
    this.blockedUntil = performance.now() + BLOCKED_FLASH_MS;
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

  private clearBubble(view: PlayerView): void {
    if (!view.bubble) return;
    view.bubble.timer.remove(false);
    view.bubble.box.destroy();
    view.bubble = null;
  }

  private redrawZones(): void {
    const zones = this.zones;
    const map = this.map;
    if (!zones) return;
    zones.clear();
    if (!map) return;
    const locked = new Set(this.lockedZoneIds);
    const total = map.width * map.height;
    for (const zone of map.zones) {
      if (!locked.has(zone.id)) continue;
      for (const i of zone.tiles) {
        if (i < 0 || i >= total || map.floor[i] == null) continue;
        const c = tileToScreen({ x: i % map.width, y: Math.floor(i / map.width) });
        zones.create(c.x - 32, c.y - 16, ZONE_LOCKED_FRAME);
      }
    }
  }

  private applyCamera(): void {
    const cam = this.scene?.cameras.main;
    if (!cam) return;
    if (cam.zoom !== this.zoom) cam.setZoom(this.zoom);
    cam.centerOn(Math.round(this.center.x), Math.round(this.center.y));
  }

  private handleResize(gameSize: Phaser.Structs.Size): void {
    this.scene?.cameras.main.setSize(gameSize.width, gameSize.height);
    this.uiCam?.setSize(gameSize.width, gameSize.height);
    this.applyCamera();
  }

  private handleWheel(_p: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number): void {
    const next = this.wheel.feed(dy, performance.now(), this.zoom);
    if (next === null) return;
    this.zoom = next;
    this.applyCamera();
    this.updateOverlays();
  }

  private handlePointerDown(pointer: Phaser.Input.Pointer): void {
    releaseFocus(document, this.opts.parent);
    this.drag = { last: { x: pointer.x, y: pointer.y }, active: false };
  }

  private handlePointerMove(pointer: Phaser.Input.Pointer): void {
    this.pointer = { x: pointer.x, y: pointer.y };
    const drag = this.drag;
    if (!drag || !pointer.isDown) return;
    if (
      !drag.active &&
      Math.hypot(pointer.x - pointer.downX, pointer.y - pointer.downY) > DRAG_THRESHOLD_PX
    ) {
      drag.active = true;
      this.follow = false;
    }
    if (drag.active) {
      const next = {
        x: this.center.x - (pointer.x - drag.last.x) / this.zoom,
        y: this.center.y - (pointer.y - drag.last.y) / this.zoom,
      };
      this.center = this.plan ? clampCenter(next, this.plan.bounds) : next;
      this.applyCamera();
    }
    drag.last = { x: pointer.x, y: pointer.y };
  }

  private handlePointerOut(): void {
    this.pointer = null;
  }

  private handlePointerUp(pointer: Phaser.Input.Pointer): void {
    const dragged = this.drag?.active ?? false;
    this.drag = null;
    if (dragged || pointer.button !== 0) return;
    const hit = this.pick({ x: pointer.x, y: pointer.y });
    if (hit?.kind === 'tile' && !this.isWalkable(hit.tile)) this.flashBlocked(hit.tile);
    routeClick(hit, this.opts);
  }

  /** Setas e WASD: um passo até o vizinho do próximo tile da rota, via `onTileClick`. */
  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.destroyed || !this.scene || !shouldHandleKey(e, this.opts.parent)) return;
    const dir = keyDirection(e.code);
    const self = this.selfView();
    const plan = this.plan;
    if (!dir || !self || !plan) return;
    if (e.code.startsWith('Arrow')) e.preventDefault();
    const target = neighborTile(nextAnchor(self.move, this.now()).tile, dir);
    if (target.x < 0 || target.y < 0 || target.x >= plan.width || target.y >= plan.height) return;
    if (!this.isWalkable(target)) {
      this.flashBlocked(target);
      return;
    }
    if (!this.keyGate.allow(`${target.x},${target.y}`, performance.now())) return;
    this.follow = true;
    routeClick({ kind: 'tile', tile: target }, this.opts);
  };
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
    const office = new PhaserOfficeGame(opts);
    const config: Phaser.Types.Core.GameConfig = {
      type: lib.AUTO,
      parent: opts.parent,
      backgroundColor: BACKGROUND,
      pixelArt: true,
      banner: false,
      audio: { noAudio: true },
      // O teclado é lido pelo próprio motor, sem capturar as teclas do chat.
      input: { keyboard: false },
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
        update(_time: number, delta: number) {
          office.tick(delta);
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
