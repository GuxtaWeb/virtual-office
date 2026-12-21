'use client';

import { useOfficeSession } from '@/features/realtime';

/**
 * STUB do Coordenador. Dono: Multiplayer (F2-MP-03). Ocupa a tela inteira atrás
 * do HUD e do chat: cria o `OfficeGame`, sincroniza os jogadores da sessão
 * (`renderAvatarSheet`), manda o clique no tile para `session.move` e mostra o
 * balão de `chat:message` dos canais OFFICE e ZONE.
 */
export function OfficeView() {
  const session = useOfficeSession();
  const message =
    session.status === 'error'
      ? (session.error?.message ?? 'Não foi possível entrar no escritório.')
      : 'Conectando ao escritório…';
  return (
    <div className="absolute inset-0 grid place-items-center bg-ink-950">
      <p className="rounded-lg bg-ink-900/90 px-4 py-2 text-sm text-ink-200 ring-1 ring-ink-700">
        {message}
      </p>
    </div>
  );
}
