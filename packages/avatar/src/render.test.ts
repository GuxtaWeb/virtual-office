import { DEFAULT_AVATAR } from '@vo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeAvatarFrame, composeAvatarSheet } from './compose';
import { renderAvatarPreview, renderAvatarSheet } from './render';

interface FakeImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** `document` mínimo: o suficiente para `createElement('canvas')` + contexto 2D. */
function installFakeDocument(options: { context?: boolean } = {}) {
  const putImageData = vi.fn<(image: FakeImageData, x: number, y: number) => void>();
  const context = {
    createImageData: (width: number, height: number): FakeImageData => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4),
    }),
    putImageData,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn((kind: string) =>
      kind === '2d' && options.context !== false ? context : null,
    ),
  };
  const createElement = vi.fn((tag: string) => {
    if (tag !== 'canvas') throw new Error(`elemento inesperado: ${tag}`);
    return canvas;
  });
  vi.stubGlobal('document', { createElement });
  return { canvas, putImageData, createElement };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('renderAvatarSheet', () => {
  it('devolve um canvas 160×256 com os pixels do compositor', () => {
    const fake = installFakeDocument();
    const canvas = renderAvatarSheet(DEFAULT_AVATAR);

    expect(canvas).toBe(fake.canvas);
    expect(fake.createElement).toHaveBeenCalledWith('canvas');
    expect(canvas.width).toBe(160);
    expect(canvas.height).toBe(256);
    expect(fake.putImageData).toHaveBeenCalledTimes(1);
    const [image, x, y] = fake.putImageData.mock.calls[0]!;
    expect([x, y]).toEqual([0, 0]);
    expect(Array.from(image.data)).toEqual(Array.from(composeAvatarSheet(DEFAULT_AVATAR).data));
  });

  it('falha com mensagem clara quando não há contexto 2D', () => {
    installFakeDocument({ context: false });
    expect(() => renderAvatarSheet(DEFAULT_AVATAR)).toThrow(/canvas 2D/i);
  });
});

describe('renderAvatarPreview', () => {
  it('devolve só o frame pedido (32×64)', () => {
    const fake = installFakeDocument();
    const canvas = renderAvatarPreview(DEFAULT_AVATAR, 'NE', 2);

    expect(canvas.width).toBe(32);
    expect(canvas.height).toBe(64);
    const [image] = fake.putImageData.mock.calls[0]!;
    expect(Array.from(image.data)).toEqual(
      Array.from(composeAvatarFrame(DEFAULT_AVATAR, 'NE', 2).data),
    );
  });

  it('usa o frame 0 (parado) por padrão', () => {
    const fake = installFakeDocument();
    renderAvatarPreview(DEFAULT_AVATAR, 'SW');
    const [image] = fake.putImageData.mock.calls[0]!;
    expect(Array.from(image.data)).toEqual(
      Array.from(composeAvatarFrame(DEFAULT_AVATAR, 'SW', 0).data),
    );
  });
});
