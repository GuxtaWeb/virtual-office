import { z } from 'zod';

/** Marcas que invertem a ordem da escrita: um texto pareceria outro. */
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Caracteres sem desenho. Ficam de fora o ZWJ e o ZWNJ: emoji compostos e alguns idiomas os usam. */
const INVISIBLE = /[\u00ad\u115f\u1160\u180e\u200b\u2060-\u2065\u3164\ufeff\uffa0]/g;

const LINE_NOISE = /[\p{Cc}\p{Zl}\p{Zp}\s]+/gu;
/** Controles, menos tab e quebra de linha. O nulo nem cabe numa coluna de texto do Postgres. */
const CONTROL_KEEPING_LINES = /(?![\n\t])\p{Cc}/gu;

const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * Nome que os outros veem (pessoa, escritório, sala): uma linha, sem controles nem caracteres
 * invisíveis. Sem isso, "Ana" e "Ana" com um caractere escondido seriam duas pessoas iguais na tela.
 */
export function nameSchema(min: number, max: number) {
  return z
    .string()
    .overwrite((value) =>
      value.replace(BIDI, '').replace(INVISIBLE, '').replace(LINE_NOISE, ' ').trim(),
    )
    .min(min)
    .max(max)
    .regex(VISIBLE, 'use pelo menos uma letra, um número ou um símbolo');
}

/** Texto livre: mantém tab e quebra de linha. */
export function cleanText(value: string): string {
  return value.replace(BIDI, '').replace(CONTROL_KEEPING_LINES, '');
}
