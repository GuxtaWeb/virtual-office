import type Phaser from 'phaser';
import { packAtlas } from './atlas';
import type { FrameGate } from './frame-gate';
import type { Pixels } from './pixels';

/**
 * O que o jogo e o editor de mapas têm em comum no Phaser: subir a cena dentro de um elemento e
 * registrar a arte num atlas.
 *
 * O Phaser só é carregado dentro de `startScene` (`await import`), então este módulo pode ser
 * importado no servidor sem tocar em `window`.
 */

type PhaserLib = typeof Phaser;

const BACKGROUND = '#12162a';

export interface SceneHost {
  bindGame(game: Phaser.Game): void;
  /** No `create` da cena: a partir daqui dá para criar objetos. */
  attach(scene: Phaser.Scene): void;
  /** No `update` da cena, uma vez por quadro. */
  tick(deltaMs: number): void;
  /** Se existe, escolhe os quadros em que a cena avança e é desenhada. */
  readonly gate?: FrameGate;
  destroy(): void;
}

async function loadPhaser(): Promise<PhaserLib> {
  // O pacote `phaser` é UMD/CJS (`default`) no navegador e ESM sem `default` em outros bundlers.
  const mod = (await import('phaser')) as PhaserLib & { default?: PhaserLib };
  return mod.default ?? mod;
}

export interface StartSceneOptions<H extends SceneHost> {
  key: string;
  parent: HTMLElement;
  /** O mouse e o toque chegam pelo Phaser? O teclado nunca: não capturar as teclas do chat. */
  pointer: boolean;
  createHost(): H;
}

/** Sobe o Phaser dentro de `parent` e resolve quando a cena está pronta. */
export async function startScene<H extends SceneHost>(opts: StartSceneOptions<H>): Promise<H> {
  const lib = await loadPhaser();
  const { parent, pointer } = opts;
  return new Promise<H>((resolve, reject) => {
    const host = opts.createHost();
    const config: Phaser.Types.Core.GameConfig = {
      type: lib.AUTO,
      parent,
      backgroundColor: BACKGROUND,
      pixelArt: true,
      banner: false,
      audio: { noAudio: true },
      input: pointer ? { keyboard: false } : { keyboard: false, mouse: false, touch: false },
      scale: {
        mode: lib.Scale.RESIZE,
        autoCenter: lib.Scale.NO_CENTER,
        width: Math.max(1, parent.clientWidth),
        height: Math.max(1, parent.clientHeight),
        expandParent: false,
      },
      callbacks: {
        // Quem sai antes de o Phaser terminar de subir já tirou `parent` da página, e o WebGL não
        // aceita tela de tamanho zero. Com 1 px, a cena chega ao fim e pode ser destruída.
        preBoot: (game) => {
          const { gate } = host;
          if (gate) {
            const step = game.step.bind(game);
            game.step = (time, delta) => {
              const elapsed = gate.next(performance.now(), delta);
              if (elapsed !== null) step(time, elapsed);
            };
          }
          game.textures.once('ready', () => {
            const { baseSize } = game.scale;
            baseSize.setSize(Math.max(1, baseSize.width), Math.max(1, baseSize.height));
          });
        },
      },
      scene: {
        key: opts.key,
        create(this: Phaser.Scene) {
          try {
            host.attach(this);
            resolve(host);
          } catch (err) {
            host.destroy();
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        },
        update(_time: number, delta: number) {
          host.tick(delta);
        },
      },
    };
    try {
      host.bindGame(new lib.Game(config));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export interface AtlasTextures {
  /** Chaves das texturas criadas, para remover depois. */
  keys: string[];
  /** Textura de cada recorte; o nome do recorte é o do quadro dentro dela. */
  textureOf: Map<string, string>;
}

/** Desenha os recortes em poucas páginas de textura: menos trocas de textura por quadro. */
export function addAtlas(
  scene: Phaser.Scene,
  prefix: string,
  frames: ReadonlyMap<string, Pixels>,
): AtlasTextures {
  const atlas = packAtlas(
    [...frames.entries()].map(([key, p]) => ({
      key,
      width: Math.max(1, p.width),
      height: Math.max(1, p.height),
    })),
    2048,
  );
  const pages = atlas.pages.map((page, i) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, page.width);
    canvas.height = Math.max(1, page.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponível.');
    return { key: `${prefix}:${i}`, canvas, ctx };
  });
  for (const [frame, p] of frames) {
    const at = atlas.placements.get(frame)!;
    if (p.width === 0 || p.height === 0) continue;
    const image = new ImageData(new Uint8ClampedArray(p.data), p.width, p.height);
    pages[at.page]!.ctx.putImageData(image, at.x, at.y);
  }
  const textures = pages.map((page) => {
    const texture = scene.textures.addCanvas(page.key, page.canvas);
    if (!texture) throw new Error(`Não foi possível registrar a textura ${page.key}.`);
    return texture;
  });
  const textureOf = new Map<string, string>();
  for (const [frame, p] of frames) {
    const at = atlas.placements.get(frame)!;
    textures[at.page]!.add(frame, 0, at.x, at.y, Math.max(1, p.width), Math.max(1, p.height));
    textureOf.set(frame, pages[at.page]!.key);
  }
  return { keys: pages.map((page) => page.key), textureOf };
}
