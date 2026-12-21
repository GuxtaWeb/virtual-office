/** Regras do balão de fala do stub (texto e duração). */

export const SPEECH_MAX_CHARS = 80;
/** Duração do balão na tela (a especificação da Fase 2 pede 5 s). */
export const SPEECH_DURATION_MS = 5_000;

/** Texto do balão: aparado e cortado com reticências. `null` se não sobrar nada. */
export function formatSpeech(text: string): string | null {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean) return null;
  if (clean.length <= SPEECH_MAX_CHARS) return clean;
  return `${clean.slice(0, SPEECH_MAX_CHARS - 1).trimEnd()}…`;
}
