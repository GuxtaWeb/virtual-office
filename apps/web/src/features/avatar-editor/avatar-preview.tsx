'use client';

import { AVATAR_SHEET, MS_PER_TILE, type AvatarAppearance, type Direction } from '@vo/shared';
import { useEffect, useState } from 'react';
import { buttonSecondary } from '@/components/ui';
import { AvatarCanvas } from './avatar-canvas';

/** Mesmo ritmo do jogo: dois frames de caminhada por tile. */
const WALK_FRAME_MS = MS_PER_TILE / 2;
const WALK_FRAMES = AVATAR_SHEET.framesPerDirection - 1;

const DIRECTION_LABELS: Record<Direction, string> = {
  SE: 'de frente, para a direita',
  SW: 'de frente, para a esquerda',
  NW: 'de costas, para a esquerda',
  NE: 'de costas, para a direita',
};

/** Preview grande: gira nas 4 direções (em sentido horário) e anima a caminhada. */
export function AvatarPreview({ appearance }: { appearance: AvatarAppearance }) {
  const [turn, setTurn] = useState(0);
  const [walking, setWalking] = useState(true);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!walking) return;
    const timer = setInterval(() => setStep((s) => (s + 1) % WALK_FRAMES), WALK_FRAME_MS);
    return () => clearInterval(timer);
  }, [walking]);

  const count = AVATAR_SHEET.directions.length;
  const direction = AVATAR_SHEET.directions[turn]!;
  const rotate = (by: number) => setTurn((t) => (t + by + count) % count);

  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl bg-ink-900 p-5 ring-1 ring-ink-800">
      <div className="grid place-items-center rounded-xl bg-ink-800 px-6 py-2">
        <AvatarCanvas
          appearance={appearance}
          direction={direction}
          frame={walking ? step + 1 : 0}
          scale={6}
          label={`Pré-visualização do avatar, ${DIRECTION_LABELS[direction]}`}
        />
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className={buttonSecondary}
          aria-label="Girar para a esquerda"
          onClick={() => rotate(-1)}
        >
          <span aria-hidden="true">⟲</span>
        </button>
        <label className="flex items-center gap-2 text-sm text-ink-200">
          <input
            type="checkbox"
            className="size-4 accent-lagoon-400"
            checked={walking}
            onChange={(event) => {
              setStep(0);
              setWalking(event.target.checked);
            }}
          />
          Andando
        </label>
        <button
          type="button"
          className={buttonSecondary}
          aria-label="Girar para a direita"
          onClick={() => rotate(1)}
        >
          <span aria-hidden="true">⟳</span>
        </button>
      </div>
    </div>
  );
}
