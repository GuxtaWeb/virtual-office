'use client';

import { cameraLabel, type Person } from './people';
import { NameTag, PersonImage, speakingOutline } from './video-tile';

const MAX_BUBBLES = 6;
/** Diâmetro em px: o avatar é ampliado em pixels inteiros para caber nele. */
const BUBBLE_SIZE = 80;

/** Pessoas em bolhas redondas, sobre o mapa. As que não cabem viram "+N". */
export function CameraBubbles({ people }: { people: readonly Person[] }) {
  const hidden = people.length - MAX_BUBBLES;
  return (
    <>
      {people.slice(0, MAX_BUBBLES).map((person) => (
        <figure
          key={person.userId}
          aria-label={cameraLabel(person)}
          data-speaking={person.speaking ? '' : undefined}
          className="group/bubble flex flex-col items-center"
          style={{ width: BUBBLE_SIZE }}
        >
          <div
            data-speaking={person.speaking ? '' : undefined}
            className={`relative overflow-hidden rounded-full bg-ink-900 shadow-lg after:rounded-full ${speakingOutline}`}
            style={{ width: BUBBLE_SIZE, height: BUBBLE_SIZE }}
          >
            <PersonImage person={person} height={BUBBLE_SIZE} />
          </div>
          <figcaption className="relative -mt-3 flex max-w-full">
            <NameTag person={person} />
          </figcaption>
        </figure>
      ))}
      {hidden > 0 ? (
        <p
          className="grid place-items-center rounded-full bg-ink-900/90 text-sm font-semibold text-ink-100 ring-1 ring-ink-700"
          style={{ width: BUBBLE_SIZE / 2, height: BUBBLE_SIZE / 2 }}
        >
          <span>
            +{hidden}
            <span className="sr-only"> {hidden === 1 ? 'pessoa' : 'pessoas'}</span>
          </span>
        </p>
      ) : null}
    </>
  );
}
