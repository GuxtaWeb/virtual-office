import type { PlayerState } from '@vo/shared';

/**
 * Valor de cada campo do hash `presence:{officeId}` (userId → JSON). Refina a proposta do
 * docs/EVENTS.md §9: além do `PlayerState`, guarda o socket dono da presença e quando ele caiu.
 * Quem lê pelo `PresenceReader` recebe só o `PlayerState`.
 */
export interface PresenceRecord {
  player: PlayerState;
  /**
   * Socket que fez o último `office:join` e é dono da presença. Uma segunda aba troca o dono, e o
   * socket antigo recebe `session:replaced`; nada do socket antigo mexe mais na presença.
   */
  socketId: string | null;
  /** Quando (ms, relógio do servidor) o socket dono caiu; `null` enquanto ele está ligado. */
  disconnectedAt: number | null;
}

export function encodeRecord(record: PresenceRecord): string {
  return JSON.stringify(record);
}

/** `null` para valor corrompido ou de outro formato (quem chama trata como ausente). */
export function decodeRecord(raw: string): PresenceRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { player, socketId, disconnectedAt } = value as Record<string, unknown>;
  if (typeof player !== 'object' || player === null) return null;
  const { userId, move } = player as Record<string, unknown>;
  if (typeof userId !== 'string' || typeof move !== 'object' || move === null) return null;
  if (socketId !== null && typeof socketId !== 'string') return null;
  if (disconnectedAt !== null && typeof disconnectedAt !== 'number') return null;
  return value as PresenceRecord;
}

/** A tolerância de reconexão acabou: a presença já não conta (e deve ser apagada). */
export function isExpired(record: PresenceRecord, now: number, graceMs: number): boolean {
  return record.disconnectedAt !== null && now - record.disconnectedAt >= graceMs;
}
