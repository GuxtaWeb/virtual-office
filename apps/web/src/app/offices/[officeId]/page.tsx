import type { Metadata } from 'next';
import { OfficeHud } from '@/components/office-hud';
import { RequireSession } from '@/components/require-session';
import { ChatPanel } from '@/features/chat';
import { OfficeView } from '@/features/office';
import { OfficeSessionProvider } from '@/features/realtime';

export const metadata: Metadata = { title: 'Escritório' };

/**
 * Ponto de integração da Fase 2 (Coordenador). Cada peça tem um dono:
 * `RequireSession` e `OfficeHud` (Frontend), `OfficeSessionProvider` e
 * `OfficeView` (Multiplayer), `ChatPanel` (Chat). A Fase 3 acrescenta voz e vídeo.
 *
 * O `SessionGate` do layout raiz já protege `/offices/*`; o `RequireSession`
 * daqui fica explícito porque o `OfficeSessionProvider` precisa do access token
 * (aninhado, ele só monta com a sessão pronta e não redireciona duas vezes).
 */
export default async function OfficePage({ params }: PageProps<'/offices/[officeId]'>) {
  const { officeId } = await params;
  return (
    <RequireSession>
      <OfficeSessionProvider officeId={officeId}>
        <div className="relative h-dvh overflow-hidden">
          <OfficeView />
          <OfficeHud />
          <ChatPanel />
        </div>
      </OfficeSessionProvider>
    </RequireSession>
  );
}
