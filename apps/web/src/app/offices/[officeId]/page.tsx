import type { Metadata } from 'next';
import { MediaBar } from '@/components/media-bar';
import { OfficeHud } from '@/components/office-hud';
import { RequireSession } from '@/components/require-session';
import { ChatPanel } from '@/features/chat';
import { OfficeView } from '@/features/office';
import { OfficeSessionProvider } from '@/features/realtime';
import { VideoControls, VideoStage } from '@/features/video';
import { OfficeMediaProvider, VoiceControls } from '@/features/voice';

export const metadata: Metadata = { title: 'Escritório' };

/**
 * Ponto de integração (Coordenador). Cada peça tem um dono: `RequireSession` e
 * `OfficeHud` (Frontend), `OfficeSessionProvider` e `OfficeView` (Multiplayer),
 * `ChatPanel` (Chat), `OfficeMediaProvider` e `VoiceControls` (Voz), `VideoStage`
 * e `VideoControls` (Vídeo). A ordem no DOM é a de empilhamento: a reunião cobre
 * o mapa e fica atrás do HUD, da barra e do chat.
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
        <OfficeMediaProvider>
          <div className="group/office relative h-dvh overflow-hidden">
            <OfficeView />
            <VideoStage />
            <OfficeHud />
            <MediaBar>
              <VoiceControls />
              <VideoControls />
            </MediaBar>
            <ChatPanel />
          </div>
        </OfficeMediaProvider>
      </OfficeSessionProvider>
    </RequireSession>
  );
}
