import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ZOOM,
  RepeatGate,
  WheelZoom,
  ZOOM_LEVELS,
  clampCenter,
  followStep,
  keyDirection,
  neighborTile,
  occlusionCoverage,
  releaseFocus,
  shouldHandleKey,
} from './controls';
import { createPixels } from './pixels';

describe('zoom', () => {
  it('só zooms inteiros de 1x a 2x', () => {
    expect(ZOOM_LEVELS).toEqual([1, 2]);
    expect(ZOOM_LEVELS).toContain(DEFAULT_ZOOM);
  });

  it('roda para cima aproxima, para baixo afasta, e não passa dos limites', () => {
    const w = new WheelZoom();
    expect(w.feed(120, 0, 2)).toBe(1);
    expect(w.feed(120, 1000, 1)).toBeNull();
    expect(w.feed(-120, 2000, 1)).toBe(2);
    expect(w.feed(-120, 3000, 2)).toBeNull();
  });

  it('trackpad: acumula deltas pequenos e respeita o intervalo entre passos', () => {
    const w = new WheelZoom();
    expect(w.feed(10, 0, 2)).toBeNull();
    expect(w.feed(10, 10, 2)).toBeNull();
    expect(w.feed(40, 20, 2)).toBe(1);
    // Logo depois, o resto do gesto não muda de novo.
    expect(w.feed(-200, 40, 1)).toBeNull();
    expect(w.feed(-200, 400, 1)).toBe(2);
  });
});

describe('câmera', () => {
  it('segue o alvo de forma suave e chega nele', () => {
    let c = { x: 0, y: 0 };
    const target = { x: 100, y: 50 };
    c = followStep(c, target, 16);
    expect(c.x).toBeGreaterThan(0);
    expect(c.x).toBeLessThan(100);
    for (let i = 0; i < 200; i++) c = followStep(c, target, 16);
    expect(c).toEqual(target);
  });

  it('salto grande (teleporte) vai direto', () => {
    expect(followStep({ x: 0, y: 0 }, { x: 5000, y: 0 }, 16)).toEqual({ x: 5000, y: 0 });
  });

  it('centro preso aos limites do mapa', () => {
    const b = { minX: -100, minY: -50, maxX: 100, maxY: 50 };
    expect(clampCenter({ x: 500, y: -500 }, b)).toEqual({ x: 100, y: -50 });
    expect(clampCenter({ x: 3, y: 4 }, b)).toEqual({ x: 3, y: 4 });
  });
});

describe('teclado', () => {
  it('setas e WASD apontam para as diagonais da tela', () => {
    expect(keyDirection('ArrowUp')).toBe('NE');
    expect(keyDirection('KeyW')).toBe('NE');
    expect(keyDirection('ArrowRight')).toBe('SE');
    expect(keyDirection('KeyD')).toBe('SE');
    expect(keyDirection('ArrowDown')).toBe('SW');
    expect(keyDirection('KeyS')).toBe('SW');
    expect(keyDirection('ArrowLeft')).toBe('NW');
    expect(keyDirection('KeyA')).toBe('NW');
    expect(keyDirection('KeyQ')).toBeNull();
  });

  it('vizinho de 1 tile em cada direção', () => {
    const t = { x: 5, y: 5 };
    expect(neighborTile(t, 'NE')).toEqual({ x: 5, y: 4 });
    expect(neighborTile(t, 'SE')).toEqual({ x: 6, y: 5 });
    expect(neighborTile(t, 'SW')).toEqual({ x: 5, y: 6 });
    expect(neighborTile(t, 'NW')).toEqual({ x: 4, y: 5 });
  });

  const parent = { contains: (n: unknown) => n === canvas };
  const canvas = { tagName: 'CANVAS' };
  const body = { tagName: 'BODY' };
  const key = (over: Record<string, unknown> = {}) => ({
    code: 'ArrowUp',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    target: body,
    ...over,
  });

  it('não rouba teclas de campos de texto nem de atalhos', () => {
    expect(shouldHandleKey(key(), parent)).toBe(true);
    expect(shouldHandleKey(key({ target: canvas }), parent)).toBe(true);
    expect(shouldHandleKey(key({ target: { tagName: 'INPUT' } }), parent)).toBe(false);
    expect(shouldHandleKey(key({ target: { tagName: 'TEXTAREA' } }), parent)).toBe(false);
    expect(
      shouldHandleKey(key({ target: { tagName: 'DIV', isContentEditable: true } }), parent),
    ).toBe(false);
    expect(shouldHandleKey(key({ target: { tagName: 'BUTTON' } }), parent)).toBe(false);
    expect(shouldHandleKey(key({ ctrlKey: true }), parent)).toBe(false);
    expect(shouldHandleKey(key({ isComposing: true }), parent)).toBe(false);
    expect(shouldHandleKey(key({ defaultPrevented: true }), parent)).toBe(false);
    expect(shouldHandleKey(key({ code: 'KeyQ' }), parent)).toBe(false);
  });

  it('num botão ou link do HUD, WASD anda e as setas ficam com ele', () => {
    for (const tagName of ['BUTTON', 'A']) {
      expect(shouldHandleKey(key({ code: 'KeyW', target: { tagName } }), parent)).toBe(true);
      expect(shouldHandleKey(key({ code: 'ArrowUp', target: { tagName } }), parent)).toBe(false);
    }
    expect(shouldHandleKey(key({ code: 'KeyW', target: { tagName: 'INPUT' } }), parent)).toBe(
      false,
    );
  });

  it('clicar no mapa tira o foco do que está fora do jogo', () => {
    let blurred = 0;
    const blur = () => void blurred++;
    releaseFocus({ activeElement: { tagName: 'BUTTON', blur }, body }, parent);
    expect(blurred).toBe(1);

    const inside = { tagName: 'CANVAS', blur };
    const page = { tagName: 'BODY', blur };
    releaseFocus({ activeElement: inside, body }, { contains: (n: unknown) => n === inside });
    releaseFocus({ activeElement: page, body: page }, parent);
    releaseFocus({ activeElement: null, body }, parent);
    expect(blurred).toBe(1);
  });

  it('tecla segurada não repete o mesmo destino', () => {
    const g = new RepeatGate(400);
    expect(g.allow('5,4', 0)).toBe(true);
    expect(g.allow('5,4', 100)).toBe(false);
    expect(g.allow('5,3', 150)).toBe(true);
    expect(g.allow('5,3', 600)).toBe(true);
  });
});

describe('oclusão', () => {
  it('mede quanto do corpo do avatar fica atrás dos pixels opacos', () => {
    const p = createPixels(40, 80);
    // Metade de baixo opaca.
    for (let y = 40; y < 80; y++) for (let x = 0; x < 40; x++) p.data[(y * 40 + x) * 4 + 3] = 255;
    const body = { left: -9, right: 9, top: -50, bottom: 1 };
    // Pés em (20, 70) no espaço do recorte: corpo de y 20 a 71.
    const half = occlusionCoverage(p, 0, 0, { x: 20, y: 70 }, body);
    expect(half).toBeGreaterThan(0.5);
    expect(half).toBeLessThan(0.7);
    expect(occlusionCoverage(p, 0, 0, { x: 20, y: 30 }, body)).toBe(0);
    expect(occlusionCoverage(p, 100, 0, { x: 20, y: 70 }, body)).toBe(0);
  });
});
