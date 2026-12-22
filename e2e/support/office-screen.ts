import { expect, type Locator, type Page } from '@playwright/test';
import {
  CLOTH_COLORS,
  createDefaultOfficeMap,
  entryTile,
  tileToScreen,
  type ClothColorId,
  type TilePos,
} from '@vo/shared';

const map = createDefaultOfficeMap();
/** Onde aparece quem entra num escritório vazio, e onde aparece quem entra depois. */
export const SPAWN = map.spawn;
export const BESIDE_SPAWN = entryTile(map, [SPAWN]);

/** A conta de quem usa a tela, para os testes que também falam direto com a API. */
export interface Account {
  userId: string;
  accessToken: string;
}

type Rgb = readonly [number, number, number];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** O balão de fala é branco; o piso mais claro do escritório não chega a isto. */
const SPEECH_WHITE: Rgb = [250, 250, 250];
/** Fundo do selo de quem fala: quase opaco, com um pouco do que há atrás. */
const SPEAKING_BADGE: { min: Rgb; max: Rgb } = { min: [15, 120, 105], max: [50, 160, 150] };
const WHITE: Rgb = [255, 255, 255];
/** Quem perdeu a conexão é desenhado translúcido, com esta opacidade. */
const DROPPED_ALPHA = 0.45;
/** O piso da Recepção. Sem o rejunte: sobre ele, o laranja translúcido ficaria da cor da pele. */
const RECEPTION_FLOOR: { min: Rgb; max: Rgb } = { min: [226, 222, 213], max: [244, 240, 232] };

function rgbOf(color: ClothColorId): Rgb {
  const hex = Number.parseInt(CLOTH_COLORS[color].slice(1), 16);
  return [hex >> 16, (hex >> 8) & 255, hex & 255];
}

/** `front` desenhada com esta opacidade sobre `back`. */
function mix(front: Rgb, back: Rgb, alpha: number): Rgb {
  const channel = (i: 0 | 1 | 2) => front[i] * alpha + back[i] * (1 - alpha);
  return [channel(0), channel(1), channel(2)];
}

/**
 * O escritório como uma pessoa o vê e ouve: HUD, chat, voz, vídeo e o canvas do jogo.
 *
 * O canvas não tem elementos para o Playwright achar, então os testes olham os pixels: a câmera
 * deixa o próprio avatar no meio da tela, e daí dá para calcular onde aparece cada tile e contar
 * ali os pixels da cor da camisa de alguém. Assim o teste prova o que foi desenhado, e não só o
 * que chegou pela rede. Com a voz é igual: mede o som que está tocando.
 */
export class OfficeScreen {
  readonly connection: Locator;
  readonly chat: Locator;
  readonly messages: Locator;
  readonly messageInput: Locator;
  readonly mediaBar: Locator;
  /** Onde a pessoa está (ou para onde está andando). */
  at: TilePos = SPAWN;
  /** Zoom do jogo: 2x ao abrir, 1x depois de `zoomOut`. */
  private zoom = 2;

  constructor(
    readonly page: Page,
    /** Cor da camisa desta pessoa: é por ela que os outros a reconhecem no canvas. */
    readonly shirt: ClothColorId,
    readonly account?: Account,
  ) {
    this.connection = page.getByRole('status').filter({ hasText: 'Conexão:' });
    this.chat = page.getByRole('complementary', { name: 'Chat' });
    this.messages = this.chat.getByRole('log');
    this.messageInput = this.chat.getByRole('textbox', { name: 'Mensagem' });
    this.mediaBar = page.getByRole('group', { name: 'Voz e vídeo' });
  }

  // ---------------------------------------------------------------- entrada e HUD

  /**
   * Entra pela lista de escritórios e espera o próprio avatar aparecer desenhado: antes disso o
   * jogo ainda está abrindo e não ouve o mouse. `at`: onde a pessoa deve aparecer.
   */
  async enter(officeName: string, at: TilePos = SPAWN): Promise<void> {
    await this.page.getByRole('link', { name: `Entrar em ${officeName}` }).click();
    this.at = at;
    this.zoom = 2;
    await this.expectConnected();
    await this.expectToSee(this);
  }

  /** F5: a pessoa volta para onde estava, com o zoom de abertura. */
  async reload(): Promise<void> {
    await this.page.reload();
    this.zoom = 2;
  }

  async leave(): Promise<void> {
    await this.page.getByRole('link', { name: 'Escritórios' }).click();
    await expect(this.page.getByRole('heading', { name: 'Seus escritórios' })).toBeVisible();
  }

  async expectConnected(): Promise<void> {
    await expect(this.connection).toHaveText(/ Conectado$/);
  }

  async expectZone(name: string): Promise<void> {
    await expect(this.page.getByText('Onde você está:').locator('..')).toContainText(name);
  }

  // ---------------------------------------------------------------- mapa

  /**
   * Clica no tile. Quem precisa saber que a pessoa chegou usa `expectToSee` na tela de outra. Para
   * clicar de novo, use na tela dela mesma: a câmera ainda pode estar andando, e o clique cairia no
   * tile vizinho.
   */
  async walkTo(tile: TilePos): Promise<void> {
    const { x, y } = await this.feetOf(tile);
    await this.page.mouse.click(x, y);
    this.at = tile;
  }

  /** Afasta a câmera, para caber mais escritório na tela. */
  async zoomOut(): Promise<void> {
    const { width, height } = this.page.viewportSize()!;
    await this.page.mouse.move(width / 2, height / 2);
    await this.page.mouse.wheel(0, 120);
    // O jogo só aplica o zoom num quadro seguinte. Em 2x, o braço do próprio avatar passa de onde
    // ele cabe em 1x.
    const arm = { x: width / 2 - 20, y: height / 2 - 10, width: 8, height: 30 };
    const shirt = rgbOf(this.shirt);
    await expect.poll(() => this.countPixels(arm, shirt, shirt), 'zoom de 1x').toBe(0);
    this.zoom = 1;
  }

  /** `true` se esta pessoa vê agora o avatar de `other` parado ou passando em `tile`. */
  async sees(other: OfficeScreen, tile: TilePos = other.at): Promise<boolean> {
    const shirt = rgbOf(other.shirt);
    return this.seesTorso(tile, shirt, shirt);
  }

  /** `true` se esta pessoa vê `other` translúcido em `tile`, que tem de ser da Recepção. */
  async seesDropped(other: OfficeScreen, tile: TilePos = other.at): Promise<boolean> {
    const shirt = rgbOf(other.shirt);
    const over = (floor: Rgb) => mix(shirt, floor, DROPPED_ALPHA);
    return this.seesTorso(tile, over(RECEPTION_FLOOR.min), over(RECEPTION_FLOOR.max));
  }

  /** `true` se há, em `tile`, um tronco com a camisa entre as cores `min` e `max`. */
  private async seesTorso(tile: TilePos, min: Rgb, max: Rgb): Promise<boolean> {
    const { x, y } = await this.feetOf(tile);
    const z = this.zoom;
    // De 15 a 33 px de mundo acima dos pés, sem pegar cabelo nem calça.
    const torso = { x: x - 11 * z, y: y - 33 * z, width: 22 * z, height: 18 * z };
    return (await this.countPixels(torso, min, max)) >= 25 * z * z;
  }

  async expectToSee(other: OfficeScreen, tile: TilePos = other.at): Promise<void> {
    await expect
      .poll(() => this.sees(other, tile), `avatar (${other.shirt}) em ${tile.x},${tile.y}`)
      .toBe(true);
  }

  /**
   * Espera `other` aparecer translúcido: caiu, e o lugar dele está guardado. A API leva 3 s para
   * avisar a queda, para a troca de token não piscar na tela de ninguém, e guarda o lugar por 30 s.
   */
  async expectToSeeDropped(other: OfficeScreen, tile: TilePos = other.at): Promise<void> {
    await expect
      .poll(
        () => this.seesDropped(other, tile),
        `${other.shirt} translúcido em ${tile.x},${tile.y}`,
      )
      .toBe(true);
  }

  async expectNotToSee(other: OfficeScreen, tile: TilePos = other.at): Promise<void> {
    await expect
      .poll(() => this.sees(other, tile), `sem avatar (${other.shirt}) em ${tile.x},${tile.y}`)
      .toBe(false);
  }

  /** `true` se há um balão de fala acima do nome de `other`. */
  async seesSpeechOf(other: OfficeScreen): Promise<boolean> {
    const { x, y } = await this.feetOf(other.at);
    const balloon = { x: x - 30, y: y - 54 * this.zoom - 48, width: 60, height: 30 };
    return (await this.countPixels(balloon, SPEECH_WHITE, WHITE)) >= 200;
  }

  /** Os pés de quem está em `tile`, na tela de quem está em `this.at`. */
  private async feetOf(tile: TilePos): Promise<{ x: number; y: number }> {
    const { width, height } = this.page.viewportSize()!;
    const self = tileToScreen(this.at);
    const target = tileToScreen(tile);
    // A câmera mira 24 px de mundo acima dos próprios pés, no meio do corpo.
    const x = width / 2 + (target.x - self.x) * this.zoom;
    const y = height / 2 + (target.y - self.y + 24) * this.zoom;
    const hidden =
      x < 0 || y < 0 || x >= width || y >= height
        ? 'fora da tela'
        : await this.page.evaluate(
            ([x, y]) => {
              // HUD, chat, barra de voz e vídeo, reunião: tudo o que cobre o mapa tem nome.
              const top = document.elementFromPoint(x!, y!);
              if (top instanceof HTMLCanvasElement) return null;
              const panel = top?.closest('[aria-label], header');
              return panel && `atrás de "${panel.getAttribute('aria-label') ?? 'HUD'}"`;
            },
            [x, y],
          );
    if (hidden) throw new Error(`O tile ${tile.x},${tile.y} está ${hidden}: escolha outro.`);
    return { x, y };
  }

  /** Pixels da área com cada canal entre `min` e `max`. */
  private async countPixels(clip: Box, min: Rgb, max: Rgb): Promise<number> {
    const png = await this.page.screenshot({ clip });
    return this.page.evaluate(
      async ({ base64, min, max }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
        context.drawImage(bitmap, 0, 0);
        const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          if ([0, 1, 2].every((c) => data[i + c]! >= min[c]! && data[i + c]! <= max[c]!)) count++;
        }
        return count;
      },
      { base64: png.toString('base64'), min, max },
    );
  }

  /**
   * O ritmo do jogo durante meio segundo: quadros desenhados por segundo, e que parte dos quadros
   * da página ele aproveitou (de 0 a 1).
   */
  async drawingRate(): Promise<{ perSecond: number; share: number }> {
    return this.page.evaluate(async () => {
      const contexts = [...document.querySelectorAll('canvas')].map((c) => c.getContext('webgl'));
      const gl = contexts.find((context) => context !== null);
      if (!gl) throw new Error('O jogo não está na página.');
      const original = gl.drawArrays;
      let drew = false;
      gl.drawArrays = (...args) => {
        drew = true;
        original.apply(gl, args);
      };
      const start = performance.now();
      let frames = 0;
      let drawn = 0;
      while (performance.now() - start < 500) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        frames++;
        if (drew) drawn++;
        drew = false;
      }
      gl.drawArrays = original;
      return { perSecond: (drawn * 1000) / (performance.now() - start), share: drawn / frames };
    });
  }

  async isDrawing(): Promise<boolean> {
    return (await this.drawingRate()).perSecond > 0;
  }

  /** `true` se há o selo de quem fala à esquerda do nome de `other`. */
  async seesSpeaking(other: OfficeScreen): Promise<boolean> {
    const { x, y } = await this.feetOf(other.at);
    const badge = { x: x - 60, y: y - 54 * this.zoom - 18, width: 60, height: 18 };
    return (await this.countPixels(badge, SPEAKING_BADGE.min, SPEAKING_BADGE.max)) >= 100;
  }

  // ---------------------------------------------------------------- editor de mapa

  /** Abre o editor, que começa em 1x com o próprio tile no meio. */
  async openEditor(): Promise<Locator> {
    await this.page.getByRole('button', { name: 'Editar mapa' }).click();
    this.zoom = 1;
    const editor = this.page.getByRole('region', { name: 'Editor de mapa' });
    await expect(editor.getByRole('button', { name: 'Aproximar' })).toBeEnabled(); // já desenhou
    return editor;
  }

  /** No editor, clica num tile com a ferramenta escolhida. */
  async paint(tile: TilePos): Promise<void> {
    const { x, y } = await this.feetOf(tile);
    await this.page.mouse.click(x, y);
  }

  /** Salva o mapa e volta ao jogo, que abre em 2x. */
  async saveMap(editor: Locator): Promise<void> {
    await editor.getByRole('button', { name: 'Salvar' }).click();
    await expect(editor.getByText('Tudo salvo')).toBeVisible();
    await editor.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect(editor).toHaveCount(0);
    this.zoom = 2;
    await this.expectToSee(this);
  }

  // ---------------------------------------------------------------- chat

  /** Escreve na conversa aberta. */
  async say(text: string): Promise<void> {
    await this.messageInput.fill(text);
    await this.messageInput.press('Enter');
  }

  /** Abre uma aba do chat: Geral, Privado ou o nome da sala. */
  async openTab(name: string): Promise<void> {
    await this.chat.getByRole('tab', { name }).click();
  }

  // ---------------------------------------------------------------- voz e vídeo

  /** Aperta um botão da barra de voz e vídeo ("Ligar microfone", "Compartilhar tela"…). */
  async press(name: string): Promise<void> {
    await this.mediaBar.getByRole('button', { name, exact: true }).click();
  }

  /**
   * Espera um botão aparecer e clica nele, sem tocar na página antes. Para o navegador, cada busca
   * do Playwright é um gesto da pessoa, e é só isso que ele espera para liberar o som numa aba nova.
   */
  async pressUntouched(name: string): Promise<void> {
    const cdp = await this.page.context().newCDPSession(this.page);
    const center = async () => {
      const { result } = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const button = [...document.querySelectorAll('button')].find(
            (b) => (b.getAttribute('aria-label') ?? b.textContent).trim() === ${JSON.stringify(name)},
          );
          if (!button) return null;
          const { x, y, width, height } = button.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2 };
        })()`,
        returnByValue: true,
      });
      return result.value as { x: number; y: number } | null;
    };
    await expect.poll(center, `botão "${name}"`).not.toBeNull();
    const { x, y } = (await center())!;
    await this.page.mouse.click(x, y);
    await cdp.detach();
  }

  /** A voz de `other` que chega a esta tela. */
  voiceOf(other: OfficeScreen): Locator {
    return this.page.locator(`audio[data-voice-user="${other.account!.userId}"]`);
  }

  /** Espera o som de `other` estar tocando de verdade, neste volume (de 0 a 1). */
  async expectToHear(other: OfficeScreen, volume: number): Promise<void> {
    const voice = this.voiceOf(other);
    await expect(voice).toHaveCount(1);
    await expect
      .poll(() => voice.evaluate((audio: HTMLAudioElement) => audio.volume), 'volume da voz')
      .toBeCloseTo(volume, 2);
    await expect.poll(() => this.listenTo(other), 'som da voz').toBeGreaterThan(0.05);
  }

  /** Não é volume zero: a voz de `other` nem sai do servidor para esta tela. */
  async expectNotToReceive(other: OfficeScreen): Promise<void> {
    await expect(this.voiceOf(other)).toHaveCount(0);
    expect(await this.listenTo(other)).toBe(0);
  }

  /**
   * Escuta por um segundo e meio (o microfone falso apita a cada meio segundo) e devolve o pico do
   * que está tocando, vindo de `other`, já com o volume. 0: silêncio.
   */
  private listenTo(other: OfficeScreen): Promise<number> {
    return this.page.evaluate(async (selector) => {
      const context = new AudioContext();
      const analysers = new Map<MediaStream, AnalyserNode>();
      const samples = new Float32Array(2048);
      let peak = 0;
      for (const end = performance.now() + 1_500; performance.now() < end;) {
        for (const audio of document.querySelectorAll<HTMLAudioElement>(selector)) {
          const stream = audio.srcObject as MediaStream | null;
          if (!stream?.getAudioTracks().length || audio.paused || audio.muted) continue;
          let analyser = analysers.get(stream);
          if (!analyser) {
            analyser = context.createAnalyser();
            context.createMediaStreamSource(stream).connect(analyser);
            analysers.set(stream, analyser);
          }
          analyser.getFloatTimeDomainData(samples);
          for (const sample of samples) peak = Math.max(peak, Math.abs(sample) * audio.volume);
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await context.close();
      return peak;
    }, `audio[data-voice-user="${other.account!.userId}"]`);
  }
}

/** Espera uma imagem ao vivo estar passando de verdade, com quadros novos chegando. */
export async function expectPlaying(figure: Locator): Promise<void> {
  const video = figure.locator('video');
  await expect(video).toBeVisible();
  const frames = () =>
    video.evaluate((el: HTMLVideoElement) => el.getVideoPlaybackQuality().totalVideoFrames);
  const before = await frames();
  await expect.poll(frames, 'quadros novos').toBeGreaterThan(before + 5);
}
