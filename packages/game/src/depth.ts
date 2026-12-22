import { isoDepth, type Point } from '@vo/shared';

/**
 * Ordem de desenho (maior = mais à frente). Tudo que fica no chão tem
 * profundidade negativa e constante; o que fica em pé usa `isoDepth` (x + y)
 * do tile mais à frente, multiplicado por 10 para sobrar espaço de desempate.
 */
export const DEPTH = {
  floor: -40,
  /** Itens planos no chão, como tapetes. */
  decal: -30,
  /** Destaque das zonas trancadas. */
  zoneOverlay: -20,
  /** Marcadores de tile (hover e o próprio jogador). */
  marker: -10,
  /** Base dos rótulos e balões, acima de qualquer objeto do mapa. */
  ui: 1_000_000,
} as const;

/** Parede ou móvel em pé cujo tile mais à frente é `front`. */
export function objectDepth(front: Point): number {
  return isoDepth(front) * 10;
}

/** Encosto e braço de assento no tile `t`: à frente de quem está sentado nele. */
export function frontDepth(t: Point): number {
  return isoDepth(t) * 10 + 7;
}

/** Avatar na posição contínua `p`: no mesmo tile, fica à frente do móvel (ex.: sentado). */
export function playerDepth(p: Point): number {
  return isoDepth(p) * 10 + 5;
}

/** Rótulos e balões: acima de tudo, mantendo a ordem entre jogadores. */
export function overlayDepth(p: Point): number {
  return DEPTH.ui + playerDepth(p);
}
