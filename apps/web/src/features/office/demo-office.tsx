'use client';

import { renderAvatarSheet } from '@vo/avatar';
import type { OfficeGame } from '@vo/game';
import {
  DEFAULT_AVATAR,
  buildWalkGrid,
  createDefaultOfficeMap,
  idleMove,
  type AvatarAppearance,
  type MoveState,
  type TilePos,
} from '@vo/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { nearestWalkable, patrolStep, planMoveTo } from './local-move';
import { useOfficeGame } from './use-office-game';

/**
 * Demonstração local da Fase 1 (`/offices/demo`): o mapa padrão, você e uma
 * pessoa de exemplo fazendo ronda. Tudo roda no navegador, sem servidor.
 * Sai quando o `OfficeView` da Fase 2 entrar.
 */

const SELF_ID = 'demo-voce';
const GUIDE_ID = 'demo-bia';

const GUIDE_AVATAR: AvatarAppearance = {
  skin: 'skin-6',
  hair: { style: 'long', color: 'black' },
  shirt: { style: 'hoodie', color: 'teal' },
  pants: { style: 'joggers', color: 'charcoal' },
  shoes: { style: 'sneakers', color: 'red' },
  accessory: { style: 'glasses', color: 'black' },
};

/** Piso livre perto do centro do mapa, onde a câmera começa. */
const SELF_START: TilePos = { x: 16, y: 12 };
/** Ronda pela área de trabalho e pela recepção, em volta do centro. */
const PATROL: readonly TilePos[] = [
  { x: 12, y: 9 },
  { x: 19, y: 9 },
  { x: 19, y: 15 },
  { x: 12, y: 15 },
];
const PATROL_PAUSE_MS = 1_200;
const HINT_MS = 2_500;

export default function DemoOffice() {
  const containerRef = useRef<HTMLDivElement>(null);
  const map = useMemo(() => createDefaultOfficeMap(), []);
  const grid = useMemo(() => buildWalkGrid(map), [map]);
  const gameRef = useRef<OfficeGame | null>(null);
  const selfMoveRef = useRef<MoveState | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const office = useOfficeGame(containerRef, {
    selfUserId: SELF_ID,
    onTileClick(tile) {
      const game = gameRef.current;
      const current = selfMoveRef.current;
      if (!game || !current) return;
      const next = planMoveTo(grid, current, tile, Date.now());
      if (!next) {
        setHint('Não dá para chegar aí.');
        return;
      }
      setHint(null);
      selfMoveRef.current = next;
      game.setPlayerMove(SELF_ID, next);
    },
  });
  const { game } = office;

  useEffect(() => {
    if (!game) return;
    gameRef.current = game;
    const now = Date.now();
    game.setMap(map);

    const selfTile = nearestWalkable(grid, SELF_START) ?? map.spawn;
    const selfMove = idleMove(selfTile, now, 'SE');
    selfMoveRef.current = selfMove;
    game.upsertPlayer({
      userId: SELF_ID,
      displayName: 'Você',
      sheet: renderAvatarSheet(DEFAULT_AVATAR),
      move: selfMove,
      isSelf: true,
    });

    const waypoints = PATROL.map((p) => nearestWalkable(grid, p)).filter(
      (t): t is TilePos => t !== null,
    );
    let guideMove = idleMove(waypoints[0] ?? selfTile, now, 'SW');
    let index = 0;
    game.upsertPlayer({
      userId: GUIDE_ID,
      displayName: 'Bia (demo)',
      sheet: renderAvatarSheet(GUIDE_AVATAR),
      move: guideMove,
      isSelf: false,
    });

    let walkTimer = 0;
    const walk = () => {
      const step = patrolStep(grid, guideMove, waypoints, index, Date.now());
      if (!step) return;
      guideMove = step.move;
      index = step.index;
      game.setPlayerMove(GUIDE_ID, guideMove);
      walkTimer = window.setTimeout(
        walk,
        Math.max(0, step.arrivesAt - Date.now()) + PATROL_PAUSE_MS,
      );
    };
    walkTimer = window.setTimeout(walk, PATROL_PAUSE_MS);
    const greetTimer = window.setTimeout(
      () => game.showSpeech(GUIDE_ID, 'Oi! Clique no chão para andar até lá.'),
      600,
    );

    return () => {
      window.clearTimeout(walkTimer);
      window.clearTimeout(greetTimer);
      game.removePlayer(GUIDE_ID);
      game.removePlayer(SELF_ID);
      if (gameRef.current === game) gameRef.current = null;
      selfMoveRef.current = null;
    };
  }, [game, grid, map]);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint]);

  return (
    <div className="absolute inset-0 overflow-hidden">
      <div
        ref={containerRef}
        role="region"
        aria-label="Escritório virtual (demonstração)"
        className="absolute inset-0"
      />

      {office.status === 'loading' ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <p className="rounded-lg bg-ink-900/90 px-4 py-2 text-sm text-ink-200 ring-1 ring-ink-700">
            Montando o escritório…
          </p>
        </div>
      ) : null}

      {office.status === 'error' ? (
        <div className="absolute inset-0 grid place-items-center p-6">
          <div
            role="alert"
            className="max-w-md rounded-xl bg-ink-900 p-5 text-center ring-1 ring-ember-500/40"
          >
            <p className="font-semibold text-ember-300">Não foi possível abrir o escritório.</p>
            <p className="mt-1 text-sm text-ink-300">{office.error.message}</p>
          </div>
        </div>
      ) : null}

      <p className="pointer-events-none absolute right-4 bottom-4 max-w-[calc(100%-2rem)] rounded-lg bg-ink-950/80 px-3 py-2 text-xs text-ink-200 ring-1 ring-ink-700">
        Clique no chão para andar · arraste para mover a câmera
      </p>

      {hint ? (
        <p
          role="status"
          className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 rounded-lg bg-ember-500/90 px-3 py-1.5 text-sm font-medium text-ink-950"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
