/** Com tudo parado, 30 quadros por segundo bastam: o que mudar aparece em até 33 ms. */
const IDLE_FRAME_MS = 1000 / 30;
/** A tela não é um relógio perfeito: sem folga, um quadro adiantado por pouco esperaria mais um. */
const TOLERANCE_MS = 4;

/**
 * Decide em quais quadros da tela o jogo trabalha. Com algo se mexendo, em todos; com tudo parado,
 * em uns 30 por segundo, para poupar processador, placa de vídeo e bateria.
 */
export class FrameGate {
  private busyUntil = -Infinity;
  private lastDrawn = -Infinity;
  private skippedMs = 0;

  /** Algo se mexe: desenhar todos os quadros pelos próximos `forMs`. */
  stir(now: number, forMs: number): void {
    this.busyUntil = Math.max(this.busyUntil, now + forMs);
  }

  /** O tempo a avançar neste quadro, com o dos pulados, ou `null` para pular. */
  next(now: number, deltaMs: number): number | null {
    const due = now - this.lastDrawn >= IDLE_FRAME_MS - TOLERANCE_MS;
    if (now >= this.busyUntil && !due) {
      this.skippedMs += deltaMs;
      return null;
    }
    const delta = this.skippedMs + deltaMs;
    this.skippedMs = 0;
    this.lastDrawn = now;
    return delta;
  }
}
