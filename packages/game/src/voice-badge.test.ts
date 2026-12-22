import { describe, expect, it } from 'vitest';
import { alphaAt, rgbAt } from './pixels';
import { VOICE_BADGES, VOICE_BADGE_SIZE, renderVoiceBadge } from './voice-badge';

function colors(kind: (typeof VOICE_BADGES)[number]): Set<string> {
  const p = renderVoiceBadge(kind);
  const found = new Set<string>();
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) if (alphaAt(p, x, y) > 0) found.add(String(rgbAt(p, x, y)));
  }
  return found;
}

describe('renderVoiceBadge', () => {
  it('é um selo do tamanho do nome, de cantos cortados', () => {
    for (const kind of VOICE_BADGES) {
      const p = renderVoiceBadge(kind);
      expect([p.width, p.height]).toEqual([VOICE_BADGE_SIZE.width, VOICE_BADGE_SIZE.height]);
      expect(alphaAt(p, 0, 0)).toBe(0);
      expect(alphaAt(p, 1, 0)).toBeGreaterThan(200);
    }
  });

  it('quem fala e quem está sem microfone não se distinguem só pela cor: o desenho muda', () => {
    const shape = (kind: (typeof VOICE_BADGES)[number]) => {
      const p = renderVoiceBadge(kind);
      const background = String(rgbAt(p, 1, 0));
      return Array.from({ length: p.width * p.height }, (_, i) =>
        String(rgbAt(p, i % p.width, Math.floor(i / p.width))) === background ? 0 : 1,
      ).join('');
    };
    expect(shape('speaking')).not.toBe(shape('muted'));
    expect(colors('speaking').size).toBeGreaterThan(1);
    expect(colors('muted').size).toBeGreaterThan(1);
  });
});
