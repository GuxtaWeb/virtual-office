'use client';

import { createZoneLookup, finalTile, nextAnchor, type ErrorCode } from '@vo/shared';
import { useMemo, useState } from 'react';
import { buttonChip, floatingPanel } from '@/components/ui';
import { useOfficeSession } from '@/features/realtime';
import { MediaError, useOfficeMedia } from '@/features/voice';
import { describeError } from '@/lib/validation';
import { PixelIcon } from './icons';
import { tileOutsideRoom } from './leave-room';

const NO_WAY_OUT = 'Não há caminho para fora desta sala.';

/** Erros do `player:move` ao sair da sala; os outros mostram a mensagem do servidor. */
const LEAVE_MESSAGES: Partial<Record<ErrorCode, string>> = {
  PATH_NOT_FOUND: NO_WAY_OUT,
  RATE_LIMITED: 'Muitas tentativas. Espere um pouco e tente de novo.',
  NOT_IN_OFFICE: 'Você não está conectado ao escritório. Espere reconectar e tente de novo.',
};

/** O que mostrar de uma falha, ou `null` se foi a própria pessoa que desistiu. */
function messageOf(error: unknown): string | null {
  if (error instanceof MediaError) return error.code === 'cancelled' ? null : error.message;
  return describeError(error, LEAVE_MESSAGES);
}

/** Um pedido por vez: enquanto um não termina, os outros cliques no mesmo botão não valem. */
function useRequest(onError: (message: string | null) => void) {
  const [busy, setBusy] = useState(false);
  async function run(request: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    onError(null);
    try {
      await request();
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Câmera, tela e "Sair da sala", na barra de voz e vídeo. */
export function VideoControls() {
  const media = useOfficeMedia();
  const [error, setError] = useState<string | null>(null);
  const camera = useRequest(setError);
  const screen = useRequest(setError);

  const cameraOn = media.self.camera !== null;
  const screenOn = media.self.screen !== null;
  const screenLabel = screenOn ? 'Parar de compartilhar' : 'Compartilhar tela';
  const canShare = screenOn || media.room?.type === 'zone';

  return (
    <div className="relative flex items-center gap-2">
      <button
        type="button"
        aria-label={cameraOn ? 'Desligar câmera' : 'Ligar câmera'}
        title={cameraOn ? 'Desligar câmera' : 'Ligar câmera'}
        aria-pressed={cameraOn}
        aria-busy={camera.busy}
        onClick={() => void camera.run(() => media.setCamera(!cameraOn))}
        className={toggleButton}
      >
        <PixelIcon name="camera" off={!cameraOn} className="size-6" />
      </button>
      <button
        type="button"
        aria-label={screenLabel}
        title={canShare ? screenLabel : 'Entre em uma sala privada para compartilhar a tela'}
        aria-pressed={screenOn}
        aria-busy={screen.busy}
        disabled={!canShare}
        onClick={() => void screen.run(() => media.setScreen(!screenOn))}
        className={toggleButton}
      >
        <PixelIcon name={screenOn ? 'stopScreen' : 'screen'} className="size-6" />
      </button>
      <LeaveRoom onError={setError} />
      {error ? (
        <div
          className={`${floatingPanel} absolute bottom-full left-1/2 mb-5 flex w-max max-w-72 -translate-x-1/2 items-start gap-2 px-3 py-2 text-xs text-rose-100 ring-rose-400/60`}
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

const toggleButton = `${buttonChip} size-10 p-0! aria-busy:animate-pulse aria-pressed:bg-lagoon-400 aria-pressed:text-ink-950 aria-pressed:ring-lagoon-400 aria-pressed:hover:bg-lagoon-300 motion-reduce:animate-none motion-reduce:transition-none`;

/** "Sair da sala": numa sala privada, anda até o primeiro tile fora dela. */
function LeaveRoom({ onError }: { onError(message: string | null): void }) {
  const { snapshot, players, selfUserId, selfZoneId, serverNow, move } = useOfficeSession();
  const { busy, run } = useRequest(onError);
  const map = snapshot?.map;
  const zoneOf = useMemo(() => (map ? createZoneLookup(map) : null), [map]);

  const room = map?.zones.find((zone) => zone.id === selfZoneId);
  const self = selfUserId ? players.get(selfUserId) : undefined;
  if (!map || !zoneOf || room?.kind !== 'PRIVATE' || !self) return null;
  // A rota atual já termina do lado de fora: é só esperar chegar.
  const leaving = zoneOf(finalTile(self.move))?.id !== room.id;

  function leave() {
    // Toda rota nova parte do próximo tile da atual (docs/EVENTS.md, movimento).
    const exit = tileOutsideRoom(map!, room!.id, nextAnchor(self!.move, serverNow()).tile);
    if (exit) void run(() => move(exit));
    else onError(NO_WAY_OUT);
  }

  return (
    <button
      type="button"
      aria-busy={busy || leaving}
      disabled={leaving}
      title={leaving ? 'Saindo da sala…' : undefined}
      onClick={leave}
      className={`${buttonChip} h-10 text-ember-300 ring-ember-500/50 hover:bg-ember-500/15 hover:text-ember-300 aria-busy:animate-pulse motion-reduce:animate-none motion-reduce:transition-none`}
    >
      <PixelIcon name="leave" className="size-6" />
      Sair da sala
    </button>
  );
}
