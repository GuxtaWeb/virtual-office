import {
  VIDEO_BUBBLE_TILES,
  VOICE_FULL_VOLUME_TILES,
  VOICE_SILENT_TILES,
  VOICE_SUBSCRIBE_TILES,
  sampleMove,
  tileDistance,
  type MoveState,
} from '@vo/shared';

/** Quem já está assinado só é solto um tile depois do limite: parado na borda, nada pisca. */
const SLACK_TILES = 1;

/** Volume da voz na área aberta (PROJECT §7.7): 1 até 2 tiles, 0 a partir de 7, em linha reta. */
export function voiceVolume(distance: number): number {
  const volume = (VOICE_SILENT_TILES - distance) / (VOICE_SILENT_TILES - VOICE_FULL_VOLUME_TILES);
  return Math.min(1, Math.max(0, volume));
}

/** Se a voz de alguém a essa distância deve estar assinada. `already`: se já está. */
export function hearsAt(distance: number, already: boolean): boolean {
  return distance <= VOICE_SUBSCRIBE_TILES + (already ? SLACK_TILES : 0);
}

/** Se a câmera de alguém a essa distância deve estar assinada. `already`: se já está. */
export function seesAt(distance: number, already: boolean): boolean {
  return distance <= VIDEO_BUBBLE_TILES + (already ? SLACK_TILES : 0);
}

/** Distância em tiles entre dois jogadores no instante `now` (relógio do servidor). */
export function playerDistance(a: MoveState, b: MoveState, now: number): number {
  return tileDistance(sampleMove(a, now).position, sampleMove(b, now).position);
}
