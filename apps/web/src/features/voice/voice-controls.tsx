'use client';

import { useState } from 'react';
import { buttonChip, floatingPanel } from '@/components/ui';
import { DeviceMenu } from './device-menu';
import { VoiceIcon } from './icons';
import { MediaError, useOfficeMedia, type OfficeMediaStatus } from './office-media';

const STATUS_TEXT: Partial<Record<OfficeMediaStatus, string>> = {
  reconnecting: 'Reconectando a voz…',
  unavailable: 'Voz indisponível. Tentando de novo…',
};

function messageOf(error: unknown): string {
  if (error instanceof MediaError) return error.message;
  return 'Não foi possível mudar o microfone. Tente de novo.';
}

/**
 * Microfone, "Ativar som", avisos da voz e dispositivos, na barra de voz e vídeo. O microfone fica
 * disponível mesmo com a voz fora do ar: o que for ligado vale quando ela voltar.
 */
export function VoiceControls() {
  const { status, self, audioBlocked, resumeAudio, setMic } = useOfficeMedia();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const micLabel = self.mic ? 'Desligar microfone' : 'Ligar microfone';

  async function toggleMic() {
    setBusy(true);
    try {
      await setMic(!self.mic);
      setError(null);
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex items-center gap-2">
      <button
        type="button"
        aria-label={micLabel}
        title={micLabel}
        aria-pressed={self.mic}
        aria-busy={busy}
        data-speaking={self.speaking || undefined}
        onClick={() => void toggleMic()}
        className={micButton}
      >
        <VoiceIcon name="mic" off={!self.mic} />
      </button>
      {audioBlocked ? (
        <button
          type="button"
          onClick={() => void resumeAudio()}
          className={`${buttonChip} h-10 text-ember-300! ring-ember-500/50! hover:bg-ember-500/15!`}
        >
          <VoiceIcon name="sound" />
          Ativar som
        </button>
      ) : null}
      <DeviceMenu />
      <p role="status" className="max-w-40 text-xs text-ember-300 empty:hidden">
        {STATUS_TEXT[status]}
      </p>
      {error ? (
        <div
          className={`${floatingPanel} absolute bottom-full left-0 mb-5 flex w-max max-w-72 items-start gap-2 px-3 py-2 text-xs text-rose-100 ring-rose-400/60`}
        >
          <p role="alert">{error}</p>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setError(null)}
            className="-my-0.5 rounded px-1 text-sm leading-none text-rose-200 outline-offset-2 hover:text-rose-50 focus-visible:outline-2 focus-visible:outline-rose-300"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}

const micButton = `${buttonChip} size-10 p-0! aria-busy:animate-pulse aria-pressed:bg-lagoon-400 aria-pressed:text-ink-950 aria-pressed:ring-lagoon-400 aria-pressed:hover:bg-lagoon-300 data-speaking:ring-4 data-speaking:ring-emerald-300! motion-reduce:animate-none motion-reduce:transition-none`;
