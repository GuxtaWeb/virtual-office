import { describe, expect, it } from 'vitest';
import { FrameGate } from './frame-gate';

/** Quadros desenhados em 1 s numa tela de `hz`, com os deltas recebidos. */
function run(gate: FrameGate, hz: number, start = 0): number[] {
  const drawn: number[] = [];
  for (let i = 1; i <= hz; i++) {
    const delta = gate.next(start + (i * 1000) / hz, 1000 / hz);
    if (delta !== null) drawn.push(delta);
  }
  return drawn;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe('FrameGate', () => {
  it('com tudo parado, desenha uns 30 quadros por segundo em qualquer tela', () => {
    for (const hz of [60, 75, 120, 144]) {
      const { length } = run(new FrameGate(), hz);
      expect(length, `${hz} Hz`).toBeGreaterThanOrEqual(24);
      expect(length, `${hz} Hz`).toBeLessThanOrEqual(34);
    }
  });

  it('com algo se mexendo, desenha todos os quadros da tela', () => {
    const gate = new FrameGate();
    gate.stir(0, 2000);
    expect(run(gate, 144)).toHaveLength(144);
  });

  it('volta a poupar quando o movimento acaba', () => {
    const gate = new FrameGate();
    gate.stir(0, 100);
    run(gate, 60);
    expect(run(gate, 60, 1000).length).toBeLessThanOrEqual(31);
  });

  it('um movimento curto não encurta um longo já avisado', () => {
    const gate = new FrameGate();
    gate.stir(0, 2000);
    gate.stir(0, 10);
    expect(run(gate, 60)).toHaveLength(60);
  });

  it('o tempo dos quadros pulados entra no próximo: balões e câmera não atrasam', () => {
    const drawn = run(new FrameGate(), 60);
    expect(sum(drawn)).toBeGreaterThan(960);
    expect(sum(drawn)).toBeLessThanOrEqual(1000.001);
  });
});
