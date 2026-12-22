'use client';

import { renderAvatarPreview } from '@vo/avatar';
import { AVATAR_SHEET, CLOTH_COLORS, type AvatarAppearance } from '@vo/shared';
import { useEffect, useEffectEvent, useRef } from 'react';
import type { VideoFeed } from '@/features/voice';
import { PixelIcon } from './icons';
import { cameraLabel, shortName, type Person } from './people';

interface LiveVideoProps {
  feed: VideoFeed;
  mirrored?: boolean;
  className?: string;
}

/** Uma imagem ao vivo. Sempre sem som: o som é da Voz, em elementos separados. */
export function LiveVideo({ feed, mirrored = false, className = 'object-cover' }: LiveVideoProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const attach = useEffectEvent((element: HTMLVideoElement) => feed.attach(element));
  // Só o `id` diz que a transmissão mudou: o mesmo elemento troca de imagem, sem piscar.
  useEffect(() => (ref.current ? attach(ref.current) : undefined), [feed.id]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      aria-hidden="true"
      className={`size-full ${mirrored ? '-scale-x-100' : ''} ${className}`}
    />
  );
}

/** Do alto do cabelo à cintura, nas linhas do frame do avatar: o que uma câmera mostraria. */
const BUST_TOP = 9;
const BUST_ROWS = 36;

/** O avatar no lugar da câmera desligada, apoiado na borda de baixo de uma tela de `height` px. */
function AvatarBust({ avatar, height }: { avatar: AvatarAppearance; height: number }) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvas = renderAvatarPreview(avatar, 'SE');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.imageRendering = 'pixelated';
    frame.current?.replaceChildren(canvas);
  }, [avatar]);

  const scale = Math.max(1, Math.floor((height * 0.92) / BUST_ROWS));
  return (
    <div className="absolute inset-x-0 bottom-0 flex justify-center">
      <div className="overflow-hidden" style={{ height: BUST_ROWS * scale }}>
        <div
          ref={frame}
          style={{
            width: AVATAR_SHEET.frameWidth * scale,
            height: AVATAR_SHEET.frameHeight * scale,
            marginTop: -BUST_TOP * scale,
          }}
        />
      </div>
    </div>
  );
}

/** A câmera da pessoa ou, desligada, o avatar sobre a cor da camisa dela. */
export function PersonImage({ person, height }: { person: Person; height: number }) {
  if (person.camera) return <LiveVideo feed={person.camera} mirrored={person.isSelf} />;
  const shirt = CLOTH_COLORS[person.avatar.shirt.color];
  return (
    <div
      className="absolute inset-0"
      style={{ backgroundColor: `color-mix(in oklab, ${shirt} 32%, var(--color-ink-800))` }}
    >
      <AvatarBust avatar={person.avatar} height={height} />
    </div>
  );
}

/** Nome sobre a imagem, com o microfone riscado de quem está mudo. */
export function NameTag({ person }: { person: Person }) {
  return (
    <span className="flex max-w-full items-center gap-1.5 rounded-md bg-ink-950/80 px-1.5 py-0.5 text-xs font-medium text-ink-50">
      {person.mic ? null : (
        <span role="img" aria-label="Microfone desligado" className="text-ember-300">
          <PixelIcon name="mic" off />
        </span>
      )}
      <span className="truncate">{shortName(person)}</span>
    </span>
  );
}

/** Contorno de quem fala, por cima da imagem (para nenhuma borda da tela o cortar). */
export const speakingOutline =
  'after:pointer-events-none after:absolute after:inset-0 after:ring-3 after:ring-transparent after:transition-shadow after:duration-150 after:ring-inset motion-reduce:after:transition-none data-speaking:after:ring-lagoon-400';

interface VideoTileProps {
  person: Person;
  width: number;
  height: number;
}

/** A tela 16:9 de uma pessoa na reunião. */
export function VideoTile({ person, width, height }: VideoTileProps) {
  return (
    <figure
      aria-label={cameraLabel(person)}
      data-speaking={person.speaking ? '' : undefined}
      style={{ width, height }}
      className={`relative shrink-0 overflow-hidden rounded-lg bg-ink-900 after:rounded-lg ${speakingOutline}`}
    >
      <PersonImage person={person} height={height} />
      <figcaption className="absolute inset-x-1.5 bottom-1.5 flex">
        <NameTag person={person} />
      </figcaption>
    </figure>
  );
}
