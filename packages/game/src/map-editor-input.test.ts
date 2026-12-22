import { createDefaultOfficeMap, tileToScreen, type Point } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { PanKeys, pickSprite, screenToWorld, shouldPan, tilesAlong } from './map-editor-input';
import { buildScenePlan } from './scene-plan';

const size = { width: 10, height: 8 };

describe('tilesAlong', () => {
  const from = (a: Point, b: Point) => tilesAlong(size, [tileToScreen(a), tileToScreen(b)]);

  it('um ponto só dá o tile dele', () => {
    expect(tilesAlong(size, [tileToScreen({ x: 3, y: 2 })])).toEqual([{ x: 3, y: 2 }]);
  });

  it('um movimento rápido não pula tiles', () => {
    expect(from({ x: 1, y: 2 }, { x: 5, y: 2 }).map((t) => t.x)).toEqual([1, 2, 3, 4, 5]);
    const diagonal = from({ x: 0, y: 0 }, { x: 7, y: 5 });
    for (let i = 1; i < diagonal.length; i++) {
      const a = diagonal[i - 1]!;
      const b = diagonal[i]!;
      expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBe(1);
    }
    expect(diagonal.at(-1)).toEqual({ x: 7, y: 5 });
  });

  it('segue a curva dos pontos e deixa de fora o que está fora do mapa', () => {
    const points = [
      { x: -3, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 3 },
    ].map(tileToScreen);
    expect(tilesAlong(size, points)).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
    ]);
  });
});

describe('screenToWorld', () => {
  it('o meio da tela é o centro da câmera, em qualquer zoom', () => {
    const view = { width: 1280, height: 720 };
    expect(screenToWorld({ x: 640, y: 360 }, view, { x: 50, y: 70 }, 1)).toEqual({ x: 50, y: 70 });
    expect(screenToWorld({ x: 660, y: 340 }, view, { x: 50, y: 70 }, 2)).toEqual({ x: 60, y: 60 });
  });
});

describe('pickSprite', () => {
  const plan = buildScenePlan(createDefaultOfficeMap());
  it('acha a parede e o móvel pelo desenho, e nada onde é transparente', () => {
    // 40 px acima do chão, no meio da parede de vidro do fundo da recepção.
    const wall = tileToScreen({ x: 0, y: 5 });
    expect(pickSprite(plan.sprites, plan.frames, { x: wall.x, y: wall.y - 50 })?.owner).toBe(
      'wall:0,5',
    );
    const table = tileToScreen({ x: 26, y: 4 }); // mesa de reunião da Sala Aurora
    const hit = pickSprite(plan.sprites, plan.frames, { x: table.x, y: table.y - 14 });
    expect(hit?.layer).toBe('furniture');
    const floor = tileToScreen({ x: 20, y: 19 });
    expect(pickSprite(plan.sprites, plan.frames, floor)).toBeNull();
  });
});

describe('PanKeys', () => {
  it('anda na direção das setas seguradas, com a mesma velocidade na diagonal', () => {
    const keys = new PanKeys();
    expect(keys.step(100)).toBeNull();
    keys.press('ArrowRight');
    expect(keys.step(100)).toEqual({ x: 60, y: 0 });
    keys.press('ArrowUp');
    const diagonal = keys.step(100)!;
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(60);
    expect(diagonal.y).toBeLessThan(0);
    keys.release('ArrowRight');
    keys.press('ArrowDown');
    expect(keys.step(100)).toBeNull(); // para cima e para baixo se anulam
    keys.clear();
    expect(keys.step(100)).toBeNull();
  });

  it('só conhece as setas', () => {
    const keys = new PanKeys();
    expect(keys.press('KeyA')).toBe(false);
    expect(keys.press('ArrowLeft')).toBe(true);
  });
});

describe('shouldPan', () => {
  const key = (target: object | null, extra = {}) => ({
    code: 'ArrowUp',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    isComposing: false,
    defaultPrevented: false,
    target,
    ...extra,
  });
  const element = (tagName: string, role: string | null = null, isContentEditable = false) => ({
    tagName,
    isContentEditable,
    getAttribute: (name: string) => (name === 'role' ? role : null),
  });

  it('vale na página e depois de clicar num botão', () => {
    expect(shouldPan(key(null))).toBe(true);
    expect(shouldPan(key(element('BODY')))).toBe(true);
    expect(shouldPan(key(element('BUTTON')))).toBe(true);
  });

  it('não vale em campos, abas, com atalhos nem para outras teclas', () => {
    expect(shouldPan(key(element('INPUT')))).toBe(false);
    expect(shouldPan(key(element('TEXTAREA')))).toBe(false);
    expect(shouldPan(key(element('SELECT')))).toBe(false);
    expect(shouldPan(key(element('DIV', null, true)))).toBe(false);
    expect(shouldPan(key(element('BUTTON', 'tab')))).toBe(false);
    expect(shouldPan(key(null, { ctrlKey: true }))).toBe(false);
    expect(shouldPan(key(null, { defaultPrevented: true }))).toBe(false);
    expect(shouldPan(key(null, { code: 'KeyW' }))).toBe(false);
  });
});
