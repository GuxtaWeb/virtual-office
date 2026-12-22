import { idleMove, type MoveState } from '@vo/shared';
import { describe, expect, it } from 'vitest';
import { hearsAt, playerDistance, seesAt, voiceVolume } from './proximity';

describe('voiceVolume', () => {
  it.each([
    [0, 1],
    [2, 1],
    [4.5, 0.5],
    [7, 0],
    [8, 0],
    [30, 0],
  ])('a %f tiles → %f', (distance, volume) => {
    expect(voiceVolume(distance)).toBeCloseTo(volume, 10);
  });

  it('cai em linha reta entre os dois limites', () => {
    expect(voiceVolume(3)).toBeCloseTo(0.8, 10);
    expect(voiceVolume(6)).toBeCloseTo(0.2, 10);
  });
});

describe('folga na borda, para não ligar e desligar sem parar', () => {
  it.each([
    [8, false, true],
    [8.01, false, false],
    [9, false, false],
    [8.5, true, true],
    [9, true, true],
    [9.01, true, false],
  ])('voz a %f tiles, já assinada: %s → %s', (distance, already, expected) => {
    expect(hearsAt(distance, already)).toBe(expected);
  });

  it.each([
    [3, false, true],
    [3.01, false, false],
    [4, true, true],
    [4.01, true, false],
  ])('câmera a %f tiles, já assinada: %s → %s', (distance, already, expected) => {
    expect(seesAt(distance, already)).toBe(expected);
  });
});

describe('playerDistance', () => {
  it('parados, é a distância entre os tiles', () => {
    expect(playerDistance(idleMove({ x: 1, y: 1 }, 0), idleMove({ x: 4, y: 5 }, 0), 0)).toBe(5);
  });

  it('usa a posição contínua de quem está andando, e não o tile', () => {
    // De (1,1) a (3,1), 250 ms por tile: aos 375 ms está em (2,5; 1).
    const walking: MoveState = {
      from: { x: 1, y: 1 },
      path: [
        { x: 2, y: 1 },
        { x: 3, y: 1 },
      ],
      startedAt: 1_000,
      direction: 'SE',
    };
    expect(playerDistance(idleMove({ x: 1, y: 1 }, 0), walking, 1_375)).toBeCloseTo(1.5, 10);
  });
});
