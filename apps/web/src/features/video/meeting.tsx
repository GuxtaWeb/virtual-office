'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { buttonChip } from '@/components/ui';
import { useStageCovered } from '@/features/office/stage-cover';
import type { VideoFeed } from '@/features/voice';
import { gridLayout } from './grid-layout';
import { PixelIcon } from './icons';
import { screenLabel, type Person } from './people';
import type { ScreenFocus } from './screen-focus';
import { LiveVideo, VideoTile } from './video-tile';

/** Espaço entre as telas, em px (`gap-3`). */
const GAP = 12;

interface MeetingProps {
  /** Nome da sala. */
  name: string;
  people: readonly Person[];
  screens: ScreenFocus;
  onFocusScreen(feedId: string): void;
  onShowMap(): void;
}

/**
 * A reunião da sala privada, na frente do mapa: a grade de pessoas ou, com alguém mostrando a
 * tela, essa tela em foco e as pessoas numa faixa ao lado. Deixa livre o espaço do HUD, da barra
 * de voz e vídeo e do chat aberto.
 */
export function Meeting({ name, people, screens, onFocusScreen, onShowMap }: MeetingProps) {
  const [listOpen, setListOpen] = useState(false);
  const listId = useId();
  useWalkKeysHeld();
  useStageCovered();

  const sharing = people.flatMap((person) =>
    person.screen ? [{ person, feed: person.screen }] : [],
  );
  const focused = sharing.find(({ feed }) => feed.id === screens.focused);

  return (
    <section aria-label={`Reunião em ${name}`} className="absolute inset-0 isolate bg-ink-950">
      <div className="absolute inset-x-3 top-18 bottom-22 flex flex-col gap-3 group-has-[[data-chat-panel]]/office:right-86">
        <div className="flex items-center gap-2">
          <h2 className="mr-auto truncate text-sm font-semibold text-ink-100">Reunião em {name}</h2>
          <button
            type="button"
            aria-expanded={listOpen}
            aria-controls={listOpen ? listId : undefined}
            onClick={() => setListOpen(!listOpen)}
            className={`${buttonChip} shrink-0 aria-expanded:bg-ink-700`}
          >
            <PixelIcon name="people" />
            Participantes ({people.length})
          </button>
          <button type="button" onClick={onShowMap} className={`${buttonChip} shrink-0`}>
            <PixelIcon name="map" />
            Ver o mapa
          </button>
        </div>
        <div className="flex min-h-0 flex-1 gap-3">
          {focused ? <FocusedScreen person={focused.person} feed={focused.feed} /> : null}
          <People people={people} aside={focused !== undefined}>
            {sharing
              .filter((other) => other !== focused)
              .map(({ person, feed }) => (
                <OtherScreen
                  key={feed.id}
                  person={person}
                  feed={feed}
                  onFocus={() => onFocusScreen(feed.id)}
                />
              ))}
          </People>
          {listOpen ? <ParticipantList id={listId} people={people} /> : null}
        </div>
      </div>
    </section>
  );
}

const WALK_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
]);

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * Com a reunião na frente, setas e WASD não andam: o avatar sairia da sala sem ninguém ver. O jogo
 * escuta no `window`, o último a receber a tecla. Ela para um passo antes, no `document`, e não na
 * captura do `window`: assim ainda passa por quem está em foco, e as setas continuam navegando em
 * menus e rolando listas.
 */
function useWalkKeysHeld() {
  useEffect(() => {
    const hold = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (WALK_KEYS.has(event.code) && !isTyping(event.target)) event.stopPropagation();
    };
    document.addEventListener('keydown', hold);
    return () => document.removeEventListener('keydown', hold);
  }, []);
}

interface ScreenProps {
  person: Person;
  feed: VideoFeed;
}

/** A tela em foco, inteira (sem cortar as bordas), com "Tela cheia". */
function FocusedScreen({ person, feed }: ScreenProps) {
  const figure = useRef<HTMLElement>(null);
  const [full, setFull] = useState(false);
  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === figure.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  function toggle() {
    const change = full ? document.exitFullscreen() : figure.current?.requestFullscreen();
    // Recusado pelo navegador: a tela continua em foco, do tamanho que estava.
    change?.catch(() => {});
  }

  return (
    <figure
      ref={figure}
      aria-label={screenLabel(person)}
      className="relative min-w-0 flex-1 overflow-hidden rounded-lg bg-black ring-1 ring-ink-700"
    >
      <LiveVideo feed={feed} className="object-contain" />
      <figcaption className="absolute bottom-1.5 left-1.5 rounded-md bg-ink-950/80 px-1.5 py-0.5 text-xs font-medium">
        {person.isSelf ? 'Você está mostrando esta tela' : screenLabel(person)}
      </figcaption>
      {document.fullscreenEnabled ? (
        <button
          type="button"
          onClick={toggle}
          className={`${buttonChip} absolute top-1.5 right-1.5 bg-ink-950/80`}
        >
          <PixelIcon name={full ? 'shrink' : 'expand'} />
          {full ? 'Sair da tela cheia' : 'Tela cheia'}
        </button>
      ) : null}
    </figure>
  );
}

/** Outra tela no ar, menor: clicar nela a põe em foco. */
function OtherScreen({ person, feed, onFocus }: ScreenProps & { onFocus(): void }) {
  const label = screenLabel(person);
  return (
    <figure
      aria-label={label}
      className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-black ring-1 ring-ink-700"
    >
      <LiveVideo feed={feed} className="object-contain" />
      <figcaption className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-md bg-ink-950/80 px-1.5 py-0.5 text-xs font-medium">
        {label}
      </figcaption>
      <button
        type="button"
        aria-label={`Pôr em foco: ${label}`}
        title="Pôr em foco"
        onClick={onFocus}
        className="absolute inset-0 rounded-lg outline-lagoon-300 hover:bg-ink-50/10 focus-visible:outline-2 focus-visible:-outline-offset-2"
      />
    </figure>
  );
}

interface PeopleProps {
  people: readonly Person[];
  /** Numa faixa ao lado da tela em foco, e não na grade. */
  aside: boolean;
  children: React.ReactNode;
}

/** As pessoas. É o mesmo elemento na grade e na faixa: as câmeras trocam de lugar sem piscar. */
function People({ people, aside, children }: PeopleProps) {
  const box = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setArea({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [aside]);

  const { columns, tileWidth, tileHeight } = aside
    ? { columns: 1, tileWidth: area.width, tileHeight: (area.width * 9) / 16 }
    : gridLayout(people.length, area.width, area.height, GAP);

  return (
    <div
      ref={box}
      tabIndex={aside ? 0 : undefined}
      className={
        aside
          ? 'w-36 shrink-0 overflow-y-auto rounded-lg [scrollbar-gutter:stable] [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-lagoon-300 min-[1100px]:w-48'
          : 'flex min-w-0 flex-1 justify-center'
      }
    >
      <div
        className={`flex gap-3 ${aside ? 'flex-col' : 'flex-wrap content-center justify-center'}`}
        style={{ width: columns * (tileWidth + GAP) - GAP }}
      >
        {children}
        {people.map((person) => (
          <VideoTile key={person.userId} person={person} width={tileWidth} height={tileHeight} />
        ))}
      </div>
    </div>
  );
}

function ParticipantList({ id, people }: { id: string; people: readonly Person[] }) {
  return (
    <ul
      id={id}
      aria-label="Participantes"
      tabIndex={0}
      className="w-60 shrink-0 divide-y divide-ink-800 overflow-y-auto rounded-lg bg-ink-900 px-3 py-1 text-sm ring-1 ring-ink-700 [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-lagoon-300"
    >
      {people.map((person) => (
        <li key={person.userId} className="flex items-center gap-2 py-2">
          <span className="mr-auto truncate">
            {person.name}
            {person.isSelf ? ' (você)' : ''}
          </span>
          {person.screen ? <State icon="screen" on label="Compartilhando a tela" /> : null}
          <State
            icon="mic"
            on={person.mic}
            label={person.mic ? 'Microfone ligado' : 'Microfone desligado'}
          />
          <State
            icon="camera"
            on={person.camera !== null}
            label={person.camera ? 'Câmera ligada' : 'Câmera desligada'}
          />
        </li>
      ))}
    </ul>
  );
}

interface StateProps {
  icon: 'mic' | 'camera' | 'screen';
  on: boolean;
  label: string;
}

function State({ icon, on, label }: StateProps) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={on ? 'text-lagoon-300' : 'text-ink-400'}
    >
      <PixelIcon name={icon} off={!on} />
    </span>
  );
}
