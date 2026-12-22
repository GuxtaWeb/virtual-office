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

type Rgb = readonly [number, number, number];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** O balão de fala é branco; o piso mais claro do escritório não chega a isto. */
const SPEECH_WHITE: Rgb = [250, 250, 250];
const WHITE: Rgb = [255, 255, 255];

/**
 * O escritório como uma pessoa o vê: HUD, chat e o canvas do jogo.
 *
 * O canvas não tem elementos para o Playwright achar, então os testes olham os pixels: a câmera
 * deixa o próprio avatar no meio da tela, e daí dá para calcular onde aparece cada tile e contar
 * ali os pixels da cor da camisa de alguém. Assim o teste prova o que foi desenhado, e não só o
 * que chegou pela rede.
 */
export class OfficeScreen {
  readonly connection: Locator;
  readonly chat: Locator;
  readonly messages: Locator;
  readonly messageInput: Locator;
  /** Onde a pessoa está (ou para onde está andando). */
  at: TilePos = SPAWN;
  /** Zoom do jogo: 2x ao abrir, 1x depois de `zoomOut`. */
  private zoom = 2;

  constructor(
    readonly page: Page,
    /** Cor da camisa desta pessoa: é por ela que os outros a reconhecem no canvas. */
    readonly shirt: ClothColorId,
  ) {
    this.connection = page.getByRole('status').filter({ hasText: 'Conexão:' });
    this.chat = page.getByRole('complementary', { name: 'Chat' });
    this.messages = this.chat.getByRole('log');
    this.messageInput = this.chat.getByRole('textbox', { name: 'Mensagem' });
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

  /** Clica no tile. Quem precisa saber que a pessoa chegou usa `expectToSee` na tela de outra. */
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
    await expect.poll(() => this.countColor(arm, this.shirt), 'zoom de 1x').toBe(0);
    this.zoom = 1;
  }

  /** `true` se esta pessoa vê agora o avatar de `other` parado ou passando em `tile`. */
  async sees(other: OfficeScreen, tile: TilePos = other.at): Promise<boolean> {
    const { x, y } = await this.feetOf(tile);
    const z = this.zoom;
    // Só o tronco: de 15 a 33 px de mundo acima dos pés, sem pegar cabelo nem calça.
    const torso = { x: x - 11 * z, y: y - 33 * z, width: 22 * z, height: 18 * z };
    return (await this.countColor(torso, other.shirt)) >= 25 * z * z;
  }

  async expectToSee(other: OfficeScreen, tile: TilePos = other.at): Promise<void> {
    await expect
      .poll(() => this.sees(other, tile), `avatar (${other.shirt}) em ${tile.x},${tile.y}`)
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
              const panel = document.elementFromPoint(x!, y!)?.closest('aside, header');
              return panel && `atrás do ${panel.tagName === 'ASIDE' ? 'chat' : 'HUD'}`;
            },
            [x, y],
          );
    if (hidden) throw new Error(`O tile ${tile.x},${tile.y} está ${hidden}: escolha outro.`);
    return { x, y };
  }

  private countColor(clip: Box, color: ClothColorId): Promise<number> {
    const hex = Number.parseInt(CLOTH_COLORS[color].slice(1), 16);
    const rgb: Rgb = [hex >> 16, (hex >> 8) & 255, hex & 255];
    return this.countPixels(clip, rgb, rgb);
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
}
