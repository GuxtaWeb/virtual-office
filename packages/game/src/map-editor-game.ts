import type Phaser from 'phaser';
import {
  MAP_MAX_SIZE,
  furnitureFootprint,
  tileIndex,
  tileToScreen,
  type FurnitureInstance,
  type OfficeMapData,
  type Point,
  type TilePos,
} from '@vo/shared';
import { pixelsToCanvas } from './canvas';
import { WheelZoom, ZOOM_LEVELS, clampCenter, releaseFocus } from './controls';
import { DEPTH } from './depth';
import { buildFloorAtlas, floorFrameName, floorVariant } from './floor-art';
import { CELL_FRAMES, renderCell } from './map-editor-art';
import {
  PanKeys,
  pickSprite,
  screenToWorld,
  shouldPan,
  tileAt,
  tilesAlong,
} from './map-editor-input';
import { EditorScenePlan, editorFrames, labelTile, zoneCells } from './map-editor-scene';
import type {
  EditorZone,
  FurnitureGhost,
  MapEditorGame,
  MapEditorGameOptions,
  MapEditorTool,
  MapPointerEvent,
} from './map-editor-types';
import type { Pixels } from './pixels';
import { addAtlas, startScene, type SceneHost } from './phaser-host';
import { furnitureSprites, mapBounds, type PlanSprite, type WorldBounds } from './scene-plan';

/**
 * Adaptador do editor de mapas no Phaser 3.90. A arte é a do jogo. As regras (o que mudou, o que
 * está sob o ponteiro, as setas) ficam nos módulos puros `map-editor-*`.
 *
 * O ponteiro vem direto do DOM, e não do Phaser: com `setPointerCapture`, um arrasto continua por
 * cima dos painéis, e os pontos agrupados pelo navegador não se perdem. Os avisos saem no máximo
 * uma vez por quadro.
 */

const TEXTURE = { floor: 'editor:floor', art: 'editor:art', cells: 'editor:cells' } as const;
/** Células sobre o chão e por cima de tudo (prévia, seleção e cursor). */
const OVERLAY_DEPTH = DEPTH.ui - 10;
/** O mesmo ponto que o jogo mira: 24 px do mundo acima dos pés. */
const FOLLOW_OFFSET_Y = -24;
const SEE_THROUGH_ALPHA = 0.3;
const GHOST_ALPHA = 0.85;

const COLOR = {
  empty: 0x3a4370,
  fits: 0x5eead4,
  blocked: 0xff6b6b,
  selected: 0xffd166,
  spawn: 0xffa36d,
} as const;
const TINT = { fits: 0xc9ffee, blocked: 0xff9a9a } as const;

const LABEL_STYLE: Phaser.Types.GameObjects.Text.TextStyle = {
  fontFamily: 'ui-sans-serif, system-ui, "Segoe UI", Roboto, Arial, sans-serif',
  fontSize: '12px',
  color: '#f4f6ff',
  backgroundColor: 'rgba(12, 15, 30, 0.85)',
  padding: { x: 6, y: 3 },
};

/** A prévia de um móvel pode passar da borda: a grade dela tem uma folga em volta do mapa. */
const MARGIN = MAP_MAX_SIZE;
const PLANE_WIDTH = MAP_MAX_SIZE * 3;

const cell = (sides: string) => `cell:${sides}`;
const FULL_CELL = cell('NE SE SW NW');

interface Label {
  text: Phaser.GameObjects.Text;
  tile: TilePos | null;
}

class PhaserMapEditor implements MapEditorGame, SceneHost {
  private readonly parent: HTMLElement;
  private game: Phaser.Game | null = null;
  private scene: Phaser.Scene | null = null;
  private uiCam: Phaser.Cameras.Scene2D.Camera | null = null;
  private destroyed = false;
  private readonly listeners = new AbortController();

  private map: OfficeMapData;
  private bounds: WorldBounds;
  private readonly plan = new EditorScenePlan();
  private frames: Map<string, Pixels> = new Map();
  private textureOf = new Map<string, string>();

  private floor: Phaser.GameObjects.Blitter | null = null;
  /** Contorno dos tiles sem piso, para saber onde o mapa acaba. */
  private empty: Phaser.GameObjects.Blitter | null = null;
  private zoneLayer: Phaser.GameObjects.Blitter | null = null;
  private floorBobs: (Phaser.GameObjects.Bob | undefined)[] = [];
  private emptyBobs: Phaser.GameObjects.Bob[] = [];
  private zoneBobs: (Phaser.GameObjects.Bob | undefined)[] = [];
  private wallImages: (Phaser.GameObjects.Image | undefined)[] = [];
  private readonly furnitureImages = new Map<string, Phaser.GameObjects.Image[]>();

  private zones: readonly EditorZone[] = [];
  private readonly zoneLabels = new Map<string, Label>();
  private spawnMark: Phaser.GameObjects.Image | null = null;
  private spawnLabel: Label | null = null;

  private tool: MapEditorTool = { seeThrough: false, pickWalls: false, cursor: null };
  private ghost: FurnitureGhost | null = null;
  private ghostImages: Phaser.GameObjects.Image[] = [];
  private selectedId: string | null = null;
  private overlay: Phaser.GameObjects.Blitter | null = null;
  private cursor: Phaser.GameObjects.Image | null = null;

  private zoom: number = ZOOM_LEVELS[0];
  private readonly wheel = new WheelZoom();
  private readonly keys = new PanKeys();
  private center: Point;
  private cameraMoved = false;

  private gesture: 'edit' | 'pan' | null = null;
  /** Onde o ponteiro está, em pixels de tela, ou `null` fora do canvas. */
  private pointer: Point | null = null;
  private pending: Point[] = [];
  private lastWorld: Point | null = null;
  /** Desvio entre o ponteiro e o pé da parede agarrada pelo alto, até soltar o botão. */
  private grab: Point = { x: 0, y: 0 };
  private lastTarget = '';
  private shiftKey = false;

  constructor(private readonly opts: MapEditorGameOptions) {
    this.parent = opts.parent;
    this.map = opts.map;
    this.bounds = mapBounds(opts.map);
    const feet = tileToScreen(opts.center);
    this.center = { x: feet.x, y: feet.y + FOLLOW_OFFSET_Y };
  }

  // ---------------------------------------------------------------- ciclo de vida

  bindGame(game: Phaser.Game): void {
    this.game = game;
    if (this.destroyed) game.destroy(true);
  }

  attach(scene: Phaser.Scene): void {
    this.scene = scene;
    const cam = scene.cameras.main;
    cam.setRoundPixels(true);
    this.uiCam = scene.cameras.add(0, 0, cam.width, cam.height, false, 'ui');
    this.uiCam.setRoundPixels(true);

    const floorAtlas = buildFloorAtlas();
    const floorTexture = scene.textures.addCanvas(TEXTURE.floor, pixelsToCanvas(floorAtlas.pixels));
    if (!floorTexture) throw new Error('Não foi possível registrar a textura do piso.');
    for (const f of floorAtlas.frames) floorTexture.add(f.name, 0, f.x, f.y, f.w, f.h);

    const cells = new Map(CELL_FRAMES.map((sides) => [cell(sides), renderCell(sides)]));
    const cellTexture = addAtlas(scene, TEXTURE.cells, cells).keys[0]!;
    this.frames = editorFrames();
    this.textureOf = addAtlas(scene, TEXTURE.art, this.frames).textureOf;

    const blitter = (texture: string, depth: number) =>
      this.world(scene.add.blitter(0, 0, texture).setDepth(depth));
    this.empty = blitter(cellTexture, DEPTH.floor - 1);
    this.floor = blitter(TEXTURE.floor, DEPTH.floor);
    this.zoneLayer = blitter(cellTexture, DEPTH.zoneOverlay);
    this.overlay = blitter(cellTexture, OVERLAY_DEPTH);
    const mark = (depth: number) =>
      this.world(scene.add.image(0, 0, cellTexture, FULL_CELL).setDepth(depth).setVisible(false));
    this.spawnMark = mark(DEPTH.marker).setTint(COLOR.spawn).setVisible(true);
    this.spawnLabel = { text: this.label('Entrada', COLOR.spawn), tile: null };
    this.cursor = mark(OVERLAY_DEPTH + 1);

    this.redraw();
    scene.scale.on('resize', this.handleResize, this);
    this.listen();
    this.applyCamera();
  }

  tick(deltaMs: number): void {
    if (!this.scene) return;
    // Uma aba que ficou para trás volta com um salto: a câmera não pula junto.
    const step = this.keys.step(Math.min(deltaMs, 50));
    if (step) this.panBy(step.x, step.y);
    this.flushPointer();
    this.applyCamera();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.listeners.abort();
    this.scene = null;
    this.uiCam = null;
    this.floorBobs = [];
    this.emptyBobs = [];
    this.zoneBobs = [];
    this.wallImages = [];
    this.furnitureImages.clear();
    this.zoneLabels.clear();
    this.ghostImages = [];
    const game = this.game;
    this.game = null;
    // O Phaser destrói cenas, texturas e o canvas no próximo passo do loop.
    game?.destroy(true);
  }

  // ---------------------------------------------------------------- mapa

  setMap(map: OfficeMapData): void {
    if (map === this.map) return;
    this.map = map;
    this.cameraMoved = true; // o ponteiro parado pode estar sobre outra coisa
    if (this.scene) this.redraw();
  }

  private redraw(): void {
    const { map } = this;
    const { width } = map;
    const changes = this.plan.update(map);
    if (changes.resized) this.reset();

    for (const i of changes.floor) {
      const kind = map.floor[i] ?? null;
      const x = i % width;
      const y = Math.floor(i / width);
      this.emptyBobs[i]!.setVisible(kind === null);
      const bob = this.floorBobs[i];
      if (kind === null) {
        bob?.setVisible(false);
        continue;
      }
      const frame = floorFrameName(kind, floorVariant(x, y));
      if (bob) bob.setFrame(frame).setVisible(true);
      else this.floorBobs[i] = this.bobAt(this.floor!, { x, y }, frame);
    }

    for (const i of changes.walls) {
      const sprite = this.plan.wallAt(i);
      const image = this.wallImages[i];
      if (!sprite) image?.setVisible(false);
      else if (image) this.place(image, sprite).setVisible(true);
      else this.wallImages[i] = this.image(sprite);
    }

    for (const id of changes.removed) {
      for (const image of this.furnitureImages.get(id) ?? []) image.destroy();
      this.furnitureImages.delete(id);
    }
    for (const { id } of changes.added) {
      this.furnitureImages.set(
        id,
        this.plan.spritesOf(id).map((sprite) => this.image(sprite)),
      );
      this.fadeFurniture(id);
    }

    const spawn = tileToScreen(map.spawn);
    this.spawnMark?.setPosition(spawn.x, spawn.y);
    if (this.spawnLabel) this.spawnLabel.tile = map.spawn;
    this.placeLabels();
    this.drawOverlay();
  }

  /** Mapa de outro tamanho: joga fora o que era do anterior. */
  private reset(): void {
    const { map } = this;
    this.bounds = mapBounds(map);
    this.floor!.clear();
    this.empty!.clear();
    this.zoneLayer!.clear();
    for (const image of this.wallImages) image?.destroy();
    for (const images of this.furnitureImages.values()) for (const image of images) image.destroy();
    this.furnitureImages.clear();
    this.floorBobs = [];
    this.zoneBobs = [];
    this.wallImages = [];
    this.emptyBobs = map.floor.map((_, i) => {
      const tile = { x: i % map.width, y: Math.floor(i / map.width) };
      // Só dois lados por tile, para a linha entre vizinhos não sair dobrada.
      return this.bobAt(this.empty!, tile, cell('NE NW')).setTint(COLOR.empty).setAlpha(0.6);
    });
  }

  private bobAt(layer: Phaser.GameObjects.Blitter, tile: TilePos, frame: string) {
    const c = tileToScreen(tile);
    return layer.create(c.x - 32, c.y - 16, frame);
  }

  private image(sprite: PlanSprite): Phaser.GameObjects.Image {
    const image = this.world(this.scene!.add.image(0, 0, this.textureOf.get(sprite.frame)!));
    return this.place(image.setOrigin(0, 0).setAlpha(this.objectAlpha()), sprite);
  }

  private place(image: Phaser.GameObjects.Image, sprite: PlanSprite): Phaser.GameObjects.Image {
    image.setTexture(this.textureOf.get(sprite.frame)!, sprite.frame);
    image.setPosition(sprite.x, sprite.y);
    if (image.depth !== sprite.depth) image.setDepth(sprite.depth);
    return image;
  }

  // ---------------------------------------------------------------- ferramenta

  setTool(tool: MapEditorTool): void {
    const faded = this.tool.seeThrough !== tool.seeThrough;
    this.tool = tool;
    if (faded) {
      for (const image of this.wallImages) image?.setAlpha(this.objectAlpha());
      for (const id of this.furnitureImages.keys()) this.fadeFurniture(id);
    }
    this.lastTarget = ''; // o ponteiro parado pode valer outro tile agora
    this.cameraMoved = true;
    this.drawCursor();
  }

  private objectAlpha(): number {
    return this.tool.seeThrough ? SEE_THROUGH_ALPHA : 1;
  }

  private fadeFurniture(id: string): void {
    const alpha = this.ghost?.movingId === id ? SEE_THROUGH_ALPHA : this.objectAlpha();
    for (const image of this.furnitureImages.get(id) ?? []) image.setAlpha(alpha);
  }

  setZones(zones: readonly EditorZone[]): void {
    this.zones = zones;
    if (!this.scene) return;
    const { width } = this.map;
    const shown = new Set<number>();
    for (const zone of zones) {
      for (const { tile, sides } of zoneCells(width, zone.tiles)) {
        const i = tileIndex(this.map, tile);
        shown.add(i);
        const bob = (this.zoneBobs[i] ??= this.bobAt(this.zoneLayer!, tile, cell(sides)));
        bob.setFrame(cell(sides)).setTint(zone.color).setVisible(true);
      }
    }
    this.zoneBobs.forEach((bob, i) => {
      if (!shown.has(i)) bob?.setVisible(false);
    });

    const ids = new Set(zones.map((zone) => zone.id));
    for (const [id, { text }] of this.zoneLabels) {
      if (ids.has(id)) continue;
      text.destroy();
      this.zoneLabels.delete(id);
    }
    for (const zone of zones) {
      let label = this.zoneLabels.get(zone.id);
      if (!label) {
        label = { text: this.label(zone.name, zone.color), tile: null };
        this.zoneLabels.set(zone.id, label);
      }
      if (label.text.text !== zone.name) label.text.setText(zone.name);
      label.tile = labelTile(width, zone.tiles);
    }
    this.placeLabels();
  }

  setGhost(ghost: FurnitureGhost | null): void {
    const before = this.ghost;
    this.ghost = ghost;
    if (!this.scene) return;
    for (const id of new Set([before?.movingId, ghost?.movingId])) if (id) this.fadeFurniture(id);

    const sprites = ghost ? furnitureSprites({ ...ghost, id: '' }, this.frames) : [];
    while (this.ghostImages.length > sprites.length) this.ghostImages.pop()!.destroy();
    sprites.forEach((sprite, i) => {
      const image = (this.ghostImages[i] ??= this.image(sprite));
      this.place(image, { ...sprite, depth: sprite.depth + 1 })
        .setAlpha(GHOST_ALPHA)
        .setTint(ghost!.fits ? TINT.fits : TINT.blocked);
    });
    this.drawOverlay();
  }

  setSelection(furnitureId: string | null): void {
    if (this.selectedId === furnitureId) return;
    this.selectedId = furnitureId;
    this.drawOverlay();
  }

  /** O chão da prévia e do móvel selecionado, por cima de tudo. */
  private drawOverlay(): void {
    const overlay = this.overlay;
    if (!overlay) return;
    overlay.clear();
    const mark = (item: Omit<FurnitureInstance, 'id'>, color: number) => {
      const tiles = furnitureFootprint({ ...item, id: '' }).map(
        (t) => (t.y + MARGIN) * PLANE_WIDTH + t.x + MARGIN,
      );
      for (const { tile, sides } of zoneCells(PLANE_WIDTH, tiles)) {
        const at = { x: tile.x - MARGIN, y: tile.y - MARGIN };
        this.bobAt(overlay, at, cell(sides)).setTint(color);
      }
    };
    const { ghost } = this;
    const selected = this.map.furniture.find((f) => f.id === this.selectedId);
    if (selected && ghost?.movingId !== selected.id) mark(selected, COLOR.selected);
    if (ghost) mark(ghost, ghost.fits ? COLOR.fits : COLOR.blocked);
  }

  private drawCursor(): void {
    const { cursor, tool } = this;
    if (!cursor) return;
    const target = this.pointer && this.gesture !== 'pan' ? this.target(this.pointer) : null;
    cursor.setVisible(tool.cursor !== null && target?.tile != null);
    if (tool.cursor === null || !target?.tile) return;
    const c = tileToScreen(target.tile);
    cursor.setPosition(c.x, c.y).setTint(tool.cursor);
  }

  // ---------------------------------------------------------------- objetos e rótulos

  /** Objeto do mundo: a câmera de interface não o desenha. */
  private world<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.uiCam?.ignore(obj);
    return obj;
  }

  /** Texto na câmera de interface, legível em qualquer zoom. Nunca é lido como HTML. */
  private label(content: string, color: number): Phaser.GameObjects.Text {
    const scene = this.scene!;
    const text = scene.add.text(0, 0, content, LABEL_STYLE).setOrigin(0.5).setDepth(DEPTH.ui);
    text.setColor(`#${color.toString(16).padStart(6, '0')}`);
    scene.cameras.main.ignore(text);
    return text;
  }

  private placeLabels(): void {
    const cam = this.scene?.cameras.main;
    if (!cam) return;
    const labels = [...this.zoneLabels.values()];
    if (this.spawnLabel) labels.push(this.spawnLabel);
    for (const { text, tile } of labels) {
      text.setVisible(tile !== null);
      if (!tile) continue;
      const p = tileToScreen(tile);
      text.setPosition(
        Math.round((p.x - Math.round(this.center.x)) * this.zoom + cam.width / 2),
        Math.round((p.y - Math.round(this.center.y)) * this.zoom + cam.height / 2),
      );
    }
  }

  // ---------------------------------------------------------------- câmera

  setZoom(zoom: number): void {
    const view = this.scene?.cameras.main;
    if (view) this.zoomAt(zoom, { x: view.width / 2, y: view.height / 2 });
  }

  /** Muda o zoom sem tirar do lugar o que está no ponto da tela. */
  private zoomAt(zoom: number, screen: Point): void {
    if (zoom === this.zoom || !(ZOOM_LEVELS as readonly number[]).includes(zoom)) return;
    const world = this.toWorld(screen);
    this.zoom = zoom;
    const after = this.toWorld(screen);
    this.moveTo({ x: this.center.x + world.x - after.x, y: this.center.y + world.y - after.y });
    this.opts.onZoomChange?.(zoom);
  }

  /** `dx` e `dy` em pixels de tela. */
  private panBy(dx: number, dy: number): void {
    this.moveTo({ x: this.center.x + dx / this.zoom, y: this.center.y + dy / this.zoom });
  }

  private moveTo(center: Point): void {
    this.center = clampCenter(center, this.bounds);
    this.cameraMoved = true;
  }

  private applyCamera(): void {
    const cam = this.scene?.cameras.main;
    if (!cam) return;
    if (cam.zoom !== this.zoom) cam.setZoom(this.zoom);
    cam.centerOn(Math.round(this.center.x), Math.round(this.center.y));
    this.placeLabels();
  }

  private handleResize(size: Phaser.Structs.Size): void {
    this.scene?.cameras.main.setSize(size.width, size.height);
    this.uiCam?.setSize(size.width, size.height);
    this.cameraMoved = true;
    this.applyCamera();
  }

  private toWorld(screen: Point): Point {
    const { width, height } = this.scene!.cameras.main;
    const center = { x: Math.round(this.center.x), y: Math.round(this.center.y) };
    return screenToWorld(screen, { width, height }, center, this.zoom);
  }

  // ---------------------------------------------------------------- ponteiro

  /** O que está sob o ponto da tela. `grab`: distância até o pé da parede vista ali. */
  private target(screen: Point): { tile: TilePos | null; furnitureId: string | null; grab: Point } {
    const world = this.toWorld(screen);
    const sprite = pickSprite(this.plan.sprites(), this.frames, world);
    const furnitureId = sprite?.layer === 'furniture' ? sprite.owner : null;
    let { grab } = this;
    let tile = tileAt(this.map, { x: world.x + grab.x, y: world.y + grab.y });
    if (this.tool.pickWalls && !this.gesture && sprite?.layer === 'wall') {
      // A face de uma parede cobre o chão de trás dela: ali, vale a parede que se vê.
      if (!tile || this.map.walls[tileIndex(this.map, tile)] == null) {
        const foot = tileToScreen(sprite.tile);
        tile = sprite.tile;
        grab = { x: foot.x - world.x, y: foot.y - world.y };
      }
    }
    return { tile, furnitureId, grab };
  }

  private emit(phase: MapPointerEvent['phase'], path: TilePos[]): void {
    const { tile, furnitureId } = this.pointer
      ? this.target(this.pointer)
      : { tile: null, furnitureId: null };
    this.lastTarget = `${tile?.x},${tile?.y},${furnitureId}`;
    this.drawCursor();
    try {
      this.opts.onPointer?.({ phase, tile, path, furnitureId, shiftKey: this.shiftKey });
    } catch (err) {
      console.error('[@vo/game] erro no callback do editor', err);
    }
  }

  /** Entrega de uma vez os movimentos desde o último quadro. */
  private flushPointer(): void {
    if (this.pending.length === 0 && !this.cameraMoved) return;
    this.cameraMoved = false;
    const points = this.pending;
    this.pending = [];
    if (this.gesture === 'pan') {
      this.drawCursor();
      return;
    }
    if (!this.pointer) return;
    if (points.length === 0) points.push(this.pointer); // o chão andou embaixo do ponteiro
    let path: TilePos[] = [];
    if (this.gesture === 'edit') {
      const line = points.map((p) => {
        const w = this.toWorld(p);
        return { x: w.x + this.grab.x, y: w.y + this.grab.y };
      });
      path = tilesAlong(this.map, this.lastWorld ? [this.lastWorld, ...line] : line);
      this.lastWorld = line.at(-1)!;
    }
    const { tile, furnitureId } = this.target(this.pointer);
    if (path.length < 2 && this.lastTarget === `${tile?.x},${tile?.y},${furnitureId}`) return;
    this.emit('move', path);
  }

  private local(e: MouseEvent): Point {
    const box = this.parent.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private readonly handleDown = (e: PointerEvent): void => {
    // Sai do campo antes: o nome digitado vale antes da próxima edição.
    releaseFocus(document, this.parent);
    if (this.gesture || !this.scene) return;
    this.pointer = this.local(e);
    this.shiftKey = e.shiftKey;
    this.parent.setPointerCapture(e.pointerId);
    if (e.button !== 0) {
      this.gesture = 'pan';
      this.drawCursor();
      return;
    }
    this.pending = [];
    const { tile, grab } = this.target(this.pointer);
    this.grab = grab;
    this.gesture = 'edit';
    const world = this.toWorld(this.pointer);
    this.lastWorld = { x: world.x + grab.x, y: world.y + grab.y };
    this.emit('down', tile ? [tile] : []);
  };

  private readonly handleMove = (e: PointerEvent): void => {
    const at = this.local(e);
    this.shiftKey = e.shiftKey;
    if (this.gesture === 'pan' && this.pointer) {
      this.panBy(this.pointer.x - at.x, this.pointer.y - at.y);
    }
    this.pointer = at;
    const points = this.gesture === 'edit' ? e.getCoalescedEvents().map((p) => this.local(p)) : [];
    this.pending.push(...points, at);
  };

  private readonly handleUp = (e: PointerEvent): void => {
    this.finish(e, 'up');
  };

  private readonly handleCancel = (e: PointerEvent): void => {
    this.finish(e, 'cancel');
  };

  private finish(e: PointerEvent, phase: 'up' | 'cancel'): void {
    const { gesture } = this;
    if (!gesture || !this.scene) return;
    if (phase === 'up') {
      this.handleMove(e);
      this.flushPointer();
    }
    if (gesture === 'edit') this.emit(phase, []);
    this.gesture = null;
    this.grab = { x: 0, y: 0 };
    this.lastWorld = null;
    this.lastTarget = '';
    this.cameraMoved = true;
  }

  private readonly handleLeave = (): void => {
    if (this.gesture || !this.scene) return;
    this.pointer = null;
    this.pending = [];
    this.emit('move', []);
  };

  private readonly handleWheel = (e: WheelEvent): void => {
    e.preventDefault(); // Ctrl + roda ampliaria a página inteira
    // `deltaMode` 1 conta linhas, e não pixels.
    const unit = e.deltaMode === 1 ? 16 : 1;
    if (!e.ctrlKey) {
      this.panBy(e.deltaX * unit, e.deltaY * unit);
      return;
    }
    const next = this.wheel.feed(e.deltaY * unit, performance.now(), this.zoom);
    if (next !== null) this.zoomAt(next, this.local(e));
  };

  private listen(): void {
    const { signal } = this.listeners;
    const { parent } = this;
    parent.style.touchAction = 'none';
    parent.addEventListener('pointerdown', this.handleDown, { signal });
    parent.addEventListener('pointermove', this.handleMove, { signal });
    parent.addEventListener('pointerup', this.handleUp, { signal });
    parent.addEventListener('pointercancel', this.handleCancel, { signal });
    parent.addEventListener('pointerleave', this.handleLeave, { signal });
    parent.addEventListener('wheel', this.handleWheel, { signal, passive: false });
    // O botão direito arrasta a câmera; o do meio ligaria a rolagem automática.
    parent.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    parent.addEventListener('mousedown', (e) => e.button === 1 && e.preventDefault(), { signal });
    window.addEventListener(
      'keydown',
      (e) => {
        if (shouldPan(e) && this.keys.press(e.code)) e.preventDefault();
      },
      { signal },
    );
    window.addEventListener('keyup', (e) => this.keys.release(e.code), { signal });
    window.addEventListener('blur', () => this.keys.clear(), { signal });
  }
}

/**
 * Sobe o editor dentro de `opts.parent` e resolve quando a cena está pronta, já com o mapa.
 * Só roda no navegador: chame dentro de `useEffect` e destrua no cleanup.
 */
export async function createMapEditorGame(opts: MapEditorGameOptions): Promise<MapEditorGame> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('createMapEditorGame só roda no navegador.');
  }
  return startScene({
    key: 'map-editor',
    parent: opts.parent,
    pointer: false,
    createHost: () => new PhaserMapEditor(opts),
  });
}
