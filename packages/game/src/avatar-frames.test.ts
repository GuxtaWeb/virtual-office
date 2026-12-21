import { AVATAR_SHEET, avatarFrameRect } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { AVATAR_ORIGIN, frameKey, sheetFrames, walkFrame } from './avatar-frames';
import { formatSpeech } from './speech';

describe('walkFrame', () => {
  it('parado usa o frame 0', () => {
    expect(walkFrame({ moving: false }, 0)).toBe(0);
    expect(walkFrame({ moving: false }, 999)).toBe(0);
  });

  it('andando percorre 1–4 em ciclo, dois frames por tile', () => {
    expect([0, 125, 250, 375, 500, 625].map((ms) => walkFrame({ moving: true }, ms))).toEqual([
      1, 2, 3, 4, 1, 2,
    ]);
  });
});

describe('frames da spritesheet', () => {
  it('registra os 20 frames com os retângulos de AVATAR_SHEET', () => {
    const frames = sheetFrames();
    expect(frames).toHaveLength(20);
    expect(new Set(frames.map((f) => f.key)).size).toBe(20);
    for (const direction of AVATAR_SHEET.directions) {
      for (let frame = 0; frame < AVATAR_SHEET.framesPerDirection; frame++) {
        const f = frames.find((x) => x.key === frameKey(direction, frame))!;
        expect({ x: f.x, y: f.y, w: f.w, h: f.h }).toEqual(avatarFrameRect(direction, frame));
      }
    }
  });

  it('a origem do sprite fica nos pés (anchor)', () => {
    expect(AVATAR_ORIGIN).toEqual({ x: 16 / 32, y: 60 / 64 });
  });
});

describe('balão de fala', () => {
  it('apara o texto e ignora mensagens vazias', () => {
    expect(formatSpeech('  oi, tudo bem?  ')).toBe('oi, tudo bem?');
    expect(formatSpeech('   ')).toBeNull();
  });

  it('corta textos longos com reticências', () => {
    const text = formatSpeech('a'.repeat(200))!;
    expect(text.length).toBeLessThanOrEqual(80);
    expect(text.endsWith('…')).toBe(true);
  });

  it('junta espaços repetidos e quebras de linha', () => {
    expect(formatSpeech('bom\n\n  dia')).toBe('bom dia');
  });
});
