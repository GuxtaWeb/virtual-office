'use client';

import { renderAvatarSheet } from '@vo/avatar';
import type { OfficeGame, PlayerVoice } from '@vo/game';
import type { AvatarAppearance, MoveState, PlayerState, TilePos } from '@vo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { useOfficeSession } from '@/features/realtime';
import { useOfficeMedia, type OfficeMedia } from '@/features/voice';
import { useIsStageCovered } from './stage-cover';
import { useOfficeGame } from './use-office-game';

const HINT_MS = 2_500;
/** Quantos ids de mensagem lembrar para não repetir o balão. */
const SEEN_MESSAGES = 200;

/** O que já foi entregue ao jogo de cada jogador. */
interface Pushed {
  displayName: string;
  avatarKey: string;
  move: MoveState;
  connected: boolean;
}

/** Uma spritesheet por aparência (o canvas é caro de montar). */
function useSheetCache() {
  const cache = useRef(new Map<string, HTMLCanvasElement>());
  return useCallback((avatar: AvatarAppearance): [string, HTMLCanvasElement] => {
    const key = JSON.stringify(avatar);
    let sheet = cache.current.get(key);
    if (!sheet) {
      sheet = renderAvatarSheet(avatar);
      cache.current.set(key, sheet);
    }
    return [key, sheet];
  }, []);
}

/** Leva ao jogo só o que mudou desde a última sincronização. */
function syncPlayers(
  game: OfficeGame,
  pushed: Map<string, Pushed>,
  players: ReadonlyMap<string, PlayerState>,
  selfUserId: string,
  sheetFor: (avatar: AvatarAppearance) => [string, HTMLCanvasElement],
): void {
  for (const userId of [...pushed.keys()]) {
    if (!players.has(userId)) {
      game.removePlayer(userId);
      pushed.delete(userId);
    }
  }
  for (const player of players.values()) {
    const before = pushed.get(player.userId);
    const [avatarKey, sheet] = sheetFor(player.avatar);
    if (!before || before.displayName !== player.displayName) {
      game.upsertPlayer({
        userId: player.userId,
        displayName: player.displayName,
        sheet,
        move: player.move,
        isSelf: player.userId === selfUserId,
      });
      if (!player.connected) game.setPlayerConnected(player.userId, false);
    } else {
      if (before.avatarKey !== avatarKey) game.setPlayerSheet(player.userId, sheet);
      if (before.move !== player.move) game.setPlayerMove(player.userId, player.move);
      if (before.connected !== player.connected) {
        game.setPlayerConnected(player.userId, player.connected);
      }
    }
    pushed.set(player.userId, {
      displayName: player.displayName,
      avatarKey,
      move: player.move,
      connected: player.connected,
    });
  }
}

/**
 * O sinal de voz de cada um. De quem está longe só se sabe se o microfone está ligado (vem do
 * servidor do escritório); se está falando, só de quem se ouve.
 */
function syncVoices(
  game: OfficeGame,
  pushed: Map<string, PlayerVoice>,
  players: ReadonlyMap<string, PlayerState>,
  selfUserId: string,
  { self, others }: Pick<OfficeMedia, 'self' | 'others'>,
): void {
  for (const userId of [...pushed.keys()]) if (!players.has(userId)) pushed.delete(userId);
  for (const { userId, media } of players.values()) {
    const feeds = userId === selfUserId ? self : others.get(userId);
    const voice = feeds?.speaking ? 'speaking' : (feeds ?? media).mic ? 'on' : 'muted';
    if (pushed.get(userId) === voice) continue;
    game.setPlayerVoice(userId, voice);
    pushed.set(userId, voice);
  }
}

function hintFor(error: unknown): string | null {
  if (!(error instanceof ApiError)) return 'Não deu para andar agora.';
  switch (error.code) {
    case 'PATH_NOT_FOUND':
      return 'Não dá para chegar aí.';
    case 'RATE_LIMITED':
    case 'NOT_IN_OFFICE':
      return null;
    default:
      return error.message;
  }
}

/**
 * O canvas do escritório ligado à sessão: mapa, relógio do servidor, jogadores, trancas, clique
 * no tile (`session.move`) e balões de `chat:message` dos canais `OFFICE` e `ZONE`.
 */
export function OfficeStage({ selfUserId }: { selfUserId: string }) {
  const session = useOfficeSession();
  const containerRef = useRef<HTMLDivElement>(null);
  const pushed = useRef(new Map<string, Pushed>());
  const pushedVoices = useRef(new Map<string, PlayerVoice>());
  const sheetFor = useSheetCache();
  const [hint, setHint] = useState<string | null>(null);

  const { game } = useOfficeGame(containerRef, {
    selfUserId,
    onTileClick(tile: TilePos) {
      session.move(tile).then(
        () => setHint(null),
        (error: unknown) => {
          const text = hintFor(error);
          if (text) setHint(text);
        },
      );
    },
  });

  const map = session.snapshot?.map;
  useEffect(() => {
    if (!game || !map) return;
    game.setMap(map);
  }, [game, map]);

  const { serverNow, snapshot } = session;
  useEffect(() => {
    if (!game) return;
    game.setClockOffset(serverNow() - Date.now());
  }, [game, serverNow, snapshot]);

  useEffect(() => {
    // Jogo novo: nada foi entregue a ele ainda.
    pushed.current = new Map();
    pushedVoices.current = new Map();
  }, [game]);

  const { players } = session;
  useEffect(() => {
    if (!game) return;
    syncPlayers(game, pushed.current, players, selfUserId, sheetFor);
  }, [game, players, selfUserId, sheetFor]);

  // Depois dos jogadores: o sinal só vale para quem já está no jogo.
  const { self, others } = useOfficeMedia();
  useEffect(() => {
    if (!game) return;
    syncVoices(game, pushedVoices.current, players, selfUserId, { self, others });
  }, [game, players, selfUserId, self, others]);

  const covered = useIsStageCovered();
  useEffect(() => {
    game?.setPaused(covered);
  }, [game, covered]);

  const { lockedZoneIds } = session;
  useEffect(() => {
    game?.setLockedZones([...lockedZoneIds]);
  }, [game, lockedZoneIds]);

  const { on } = session;
  const playersRef = useRef(players);
  useEffect(() => {
    playersRef.current = players;
  }, [players]);
  useEffect(() => {
    if (!game) return;
    const seen = new Set<string>();
    return on('chat:message', (message) => {
      if (message.channel !== 'OFFICE' && message.channel !== 'ZONE') return;
      if (seen.has(message.id) || !playersRef.current.has(message.senderId)) return;
      seen.add(message.id);
      if (seen.size > SEEN_MESSAGES) seen.delete(seen.values().next().value!);
      game.showSpeech(message.senderId, message.text);
    });
  }, [game, on]);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);

  return (
    <>
      <div ref={containerRef} className="absolute inset-0" />
      {hint ? (
        <p
          role="status"
          className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 rounded-lg bg-ink-900/90 px-3 py-1.5 text-sm text-ink-200 ring-1 ring-ink-700"
        >
          {hint}
        </p>
      ) : null}
    </>
  );
}
