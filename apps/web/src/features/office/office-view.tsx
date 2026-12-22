'use client';

import Link from 'next/link';
import { useOfficeSession } from '@/features/realtime';
import { OfficeStage } from './office-stage';

const cardClass =
  'flex max-w-sm flex-col items-center gap-3 rounded-lg bg-ink-900/90 px-5 py-4 text-center text-sm text-ink-200 ring-1 ring-ink-700';

/**
 * O escritório em tela cheia, atrás do HUD e do chat: o canvas (`OfficeStage`) depois do
 * primeiro join e os avisos de conexão (conectando, reconectando, outra aba, erro).
 */
export function OfficeView() {
  const session = useOfficeSession();
  const { status, error, snapshot, selfUserId } = session;
  const ended = status === 'replaced' || status === 'error';
  const showStage = snapshot !== null && selfUserId !== null && !ended;

  return (
    <div className="absolute inset-0 bg-ink-950">
      {showStage ? <OfficeStage selfUserId={selfUserId} /> : null}

      {status === 'replaced' ? (
        <div className="absolute inset-0 grid place-items-center bg-ink-950/80">
          <div className={cardClass}>
            <p className="font-medium text-ink-100">Você abriu este escritório em outra aba</p>
            <p>Só uma aba por vez fica no escritório.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-ink-700 px-3 py-1.5 text-ink-100 hover:bg-ink-600"
            >
              Usar nesta aba
            </button>
          </div>
        </div>
      ) : status === 'error' ? (
        <div className="absolute inset-0 grid place-items-center">
          <div role="alert" className={cardClass}>
            <p>{error?.message ?? 'Não foi possível entrar no escritório.'}</p>
            <Link href="/offices" className="text-ink-100 underline underline-offset-2">
              Voltar aos escritórios
            </Link>
          </div>
        </div>
      ) : !showStage ? (
        <div className="absolute inset-0 grid place-items-center">
          <p className="rounded-lg bg-ink-900/90 px-4 py-2 text-sm text-ink-200 ring-1 ring-ink-700">
            Conectando ao escritório…
          </p>
        </div>
      ) : status !== 'joined' ? (
        <p
          role="status"
          className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-ink-900/90 px-3 py-1 text-xs text-ink-200 ring-1 ring-ink-700"
        >
          Reconectando…
        </p>
      ) : null}
    </div>
  );
}
