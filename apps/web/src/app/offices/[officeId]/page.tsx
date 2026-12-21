import type { Metadata } from 'next';
import { OfficeHud } from '@/components/office-hud';
import { RequireSession } from '@/components/require-session';
import { ChatPanel } from '@/features/chat';
import { OfficeView } from '@/features/office';
import { OfficeSessionProvider } from '@/features/realtime';

export const metadata: Metadata = { title: 'Escritório' };

interface OfficePageProps {
  params: Promise<{ officeId: string }>;
}

/**
 * Ponto de integração da Fase 2 (Coordenador). Cada peça tem um dono:
 * `RequireSession` e `OfficeHud` (Frontend), `OfficeSessionProvider` e
 * `OfficeView` (Multiplayer), `ChatPanel` (Chat). A Fase 3 acrescenta voz e vídeo.
 */
export default async function OfficePage({ params }: OfficePageProps) {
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
