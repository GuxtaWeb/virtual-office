'use client';

import { useEffect, useState } from 'react';
import { buttonChip, floatingPanel } from '@/components/ui';
import { useOfficeSession } from '@/features/realtime';
import { useOfficeMedia, type OfficeMediaStatus } from '@/features/voice';
import { CameraBubbles } from './camera-bubbles';
import { PixelIcon } from './icons';
import { Meeting } from './meeting';
import { peopleInMedia, type Person } from './people';
import { followScreens, NO_SCREENS } from './screen-focus';

/**
 * Faixa das bolhas: abaixo do HUD e ao lado do chat aberto, em duas linhas quando não couber em
 * uma. O mouse passa direto para o mapa.
 */
const bubbleRow =
  'pointer-events-none absolute inset-x-3 top-18 flex flex-wrap items-center justify-center gap-3 group-has-[[data-chat-panel]]/office:right-86';

/** Câmeras sobre o mapa: bolhas de quem está perto na área aberta e, na sala privada, a reunião. */
export function VideoStage() {
  const session = useOfficeSession();
  const media = useOfficeMedia();
  const { snapshot, status } = session;
  const { room } = media;
  if (!snapshot || status === 'replaced' || status === 'error' || !room) return null;

  const people = peopleInMedia(session, media);
  if (room.type === 'zone') {
    const zone = snapshot.map.zones.find((z) => z.id === room.zoneId);
    return (
      <PrivateRoom
        // Sair da sala descarta a escolha entre o mapa e a reunião.
        key={room.zoneId}
        name={zone?.name ?? 'sala privada'}
        people={people}
        mediaStatus={media.status}
      />
    );
  }

  const withCamera = people.filter((person) => person.camera);
  if (withCamera.length === 0) return null;
  return (
    <section aria-label="Câmeras por perto" className={bubbleRow}>
      <CameraBubbles people={withCamera} />
    </section>
  );
}

/** Quanto tempo sozinho na sala até o mapa voltar. */
const ALONE_MS = 2_000;

/**
 * A reunião abre na hora em que há mais alguém na sala. Só fecha depois de um tempo sozinho, e
 * nunca enquanto a própria conexão está voltando: uma queda curta, de qualquer lado, não troca a
 * tela de ninguém.
 */
function useHasCompany(company: boolean, status: OfficeMediaStatus): boolean {
  const [open, setOpen] = useState(company);
  if (company && !open) setOpen(true);
  const settled = status === 'connected' || status === 'unavailable';
  useEffect(() => {
    if (company || !open || !settled) return;
    const timer = setTimeout(() => setOpen(false), ALONE_MS);
    return () => clearTimeout(timer);
  }, [company, open, settled]);
  return open || company;
}

interface PrivateRoomProps {
  name: string;
  people: readonly Person[];
  mediaStatus: OfficeMediaStatus;
}

function PrivateRoom({ name, people, mediaStatus }: PrivateRoomProps) {
  const hasCompany = useHasCompany(
    people.some((person) => !person.isSelf),
    mediaStatus,
  );
  const [choice, setChoice] = useState<'meeting' | 'map' | null>(null);

  // Fica aqui, e não na reunião, para a tela mais recente ser lembrada também com o mapa à vista.
  const [screens, setScreens] = useState(NO_SCREENS);
  const current = followScreens(
    screens,
    people.flatMap((person) => (person.screen ? [person.screen.id] : [])),
  );
  if (current !== screens) setScreens(current);

  if ((choice ?? (hasCompany ? 'meeting' : 'map')) === 'meeting') {
    return (
      <Meeting
        name={name}
        people={people}
        screens={current}
        onFocusScreen={(focused) => setScreens({ ...current, focused })}
        onShowMap={() => setChoice('map')}
      />
    );
  }
  return (
    <section aria-label={`Pessoas em ${name}`} className={bubbleRow}>
      <CameraBubbles people={people} />
      <div className={`${floatingPanel} shrink-0 p-1.5`}>
        <button type="button" onClick={() => setChoice('meeting')} className={buttonChip}>
          <PixelIcon name="meeting" />
          Ver a reunião
        </button>
      </div>
    </section>
  );
}
