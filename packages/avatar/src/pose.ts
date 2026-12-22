/**
 * Poses dos frames. Frame 0 = parado; 1–4 = ciclo de caminhada
 * (passo esquerdo, passagem, passo direito, passagem).
 */
export interface Pose {
  /** Sobe (negativo) o tronco e a cabeça. */
  bob: number;
  /** Quanto cada pé sai do chão. */
  liftL: number;
  liftR: number;
  /** Balanço vertical de cada braço. */
  armL: number;
  armR: number;
}

export const POSES: readonly Pose[] = [
  { bob: 0, liftL: 0, liftR: 0, armL: 0, armR: 0 },
  { bob: 0, liftL: 2, liftR: 0, armL: 1, armR: -1 },
  { bob: -1, liftL: 1, liftR: 0, armL: 0, armR: 0 },
  { bob: 0, liftL: 0, liftR: 2, armL: -1, armR: 1 },
  { bob: -1, liftL: 0, liftR: 1, armL: 0, armR: 0 },
];

/** Frente (SE/SW) ou costas (NE/NW). A arte base olha para a direita; SW e NW são espelhos. */
export type View = 'front' | 'back';

/** Canto superior esquerdo da cabeça (14×14) com o avatar parado. */
export const HEAD_X = 9;
export const HEAD_Y = 17;
export const TORSO_TOP = 31;
export const WAIST = 44;
/** Última linha da perna (antes do sapato) e da sola, com o pé no chão. */
export const LEG_BOTTOM = 55;
export const SOLE = 59;
