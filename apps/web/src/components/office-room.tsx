'use client';

import { useState } from 'react';
import { ChatPanel } from '@/features/chat';
import { MapEditor } from '@/features/map-editor';
import { OfficeView } from '@/features/office';
import { useOfficeSession } from '@/features/realtime';
import { VideoControls, VideoStage } from '@/features/video';
import { VoiceControls } from '@/features/voice';
import { MediaBar } from './media-bar';
import { OfficeHud } from './office-hud';

/**
 * Tudo o que aparece dentro do escritório. Ponto de integração (Coordenador); cada peça tem um
 * dono: `OfficeView` (Multiplayer), `VideoStage` e `VideoControls` (Vídeo), `OfficeHud` e
 * `MediaBar` (Frontend), `VoiceControls` (Voz), `ChatPanel` (Chat) e `MapEditor` (Editor de mapas).
 *
 * A ordem no DOM é a de empilhamento: a reunião cobre o mapa e fica atrás do HUD, da barra e do
 * chat. O editor fica no lugar do jogo e da reunião, com a sessão viva: a conversa continua.
 */
export function OfficeRoom() {
  const { status } = useOfficeSession();
  const [editing, setEditing] = useState(false);
  // Fora do escritório (removido, por exemplo), quem explica é a `OfficeView`.
  const showEditor = editing && status !== 'error';
  return (
    <div className="group/office relative h-dvh overflow-hidden">
      {showEditor ? (
        <MapEditor onClose={() => setEditing(false)} />
      ) : (
        <>
          <OfficeView />
          <VideoStage />
        </>
      )}
      <OfficeHud onEditMap={showEditor ? undefined : () => setEditing(true)} />
      <MediaBar>
        <VoiceControls />
        <VideoControls />
      </MediaBar>
      <ChatPanel />
    </div>
  );
}
