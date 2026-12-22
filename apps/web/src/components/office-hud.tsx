'use client';

import type { ErrorCode, ZoneDef } from '@vo/shared';
import Link from 'next/link';
import { useState } from 'react';
import {
  useOfficeSession,
  type OfficeSession,
  type OfficeSessionStatus,
} from '@/features/realtime';
import { adminPath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { describeError } from '@/lib/validation';
import { buttonChip, floatingPanel } from './ui';

const PULSE = 'animate-pulse motion-reduce:animate-none';

const STATUS: Readonly<Record<OfficeSessionStatus, { label: string; dot: string }>> = {
  connecting: { label: 'Conectando…', dot: `bg-amber-400 ${PULSE}` },
  joined: { label: 'Conectado', dot: 'bg-emerald-400' },
  reconnecting: { label: 'Reconectando…', dot: `bg-amber-400 ${PULSE}` },
  // O aviso completo de `replaced` (a sessão foi para outra aba) é do Multiplayer.
  replaced: { label: 'Desconectado', dot: 'bg-ink-400' },
  error: { label: 'Erro de conexão', dot: 'bg-rose-400' },
};

/** Erros do `zone:lock` (docs/EVENTS.md): `NOT_IN_OFFICE`, `NOT_IN_ZONE`, `FORBIDDEN`. */
const LOCK_MESSAGES: Partial<Record<ErrorCode, string>> = {
  NOT_IN_ZONE: 'Você precisa estar dentro da sala para trancar ou destrancar.',
  FORBIDDEN: 'Só as salas privadas podem ser trancadas.',
  NOT_IN_OFFICE: 'Você não está conectado ao escritório. Espere reconectar e tente de novo.',
  RATE_LIMITED: 'Muitas tentativas. Espere um pouco e tente de novo.',
  INTERNAL: 'Não foi possível mudar a tranca da sala. Tente de novo.',
};

/**
 * Barra sobre o canvas do escritório: volta para a lista, nome do escritório,
 * conexão, zona atual com "Trancar sala"/"Destrancar" nas zonas `PRIVATE`,
 * "Editar mapa" (dono e administradores), "Pessoas", "Seu avatar" e "Sair" (da
 * conta). Voz e vídeo ficam na `MediaBar`. Sem `onEditMap`, o editor já está aberto.
 */
export function OfficeHud({ onEditMap }: { onEditMap?: () => void }) {
  const session = useOfficeSession();
  const logout = useSession((s) => s.logout);
  const { snapshot, selfZoneId, status, players, selfUserId } = session;
  const role = (selfUserId && players.get(selfUserId)?.role) || 'MEMBER';
  const zone = (selfZoneId && snapshot?.map.zones.find((z) => z.id === selfZoneId)) || null;
  const connection = STATUS[status];

  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-start justify-between gap-2 p-3">
      <div
        className={`${floatingPanel} flex max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2`}
      >
        <Link
          href="/offices"
          className="rounded-sm text-sm font-medium text-ink-200 outline-offset-2 hover:text-ink-50 focus-visible:outline-2 focus-visible:outline-lagoon-300"
        >
          <span aria-hidden="true">←</span> Escritórios
        </Link>
        <span aria-hidden="true" className="h-5 w-px bg-ink-700" />
        <h1 className="max-w-[16rem] truncate text-sm font-semibold text-ink-50">
          {snapshot?.office.name ?? 'Escritório'}
        </h1>
        <p
          role="status"
          title={status === 'error' ? session.error?.message : undefined}
          className="flex items-center gap-1.5 text-xs text-ink-300"
        >
          <span className="sr-only">Conexão: </span>
          <span aria-hidden="true" className={`size-2 rounded-full ${connection.dot}`} />
          {connection.label}
        </p>
        {snapshot ? (
          // A chave zera o estado da tranca (envio e erro) a cada troca de zona.
          <ZoneStatus
            key={selfZoneId ?? ''}
            zone={zone}
            locked={zone ? session.lockedZoneIds.has(zone.id) : false}
            canLock={status === 'joined'}
            setZoneLock={session.setZoneLock}
          />
        ) : null}
      </div>

      <div className={`${floatingPanel} flex flex-wrap items-center gap-1.5 px-2 py-1.5`}>
        {snapshot && onEditMap && role !== 'MEMBER' ? (
          <button type="button" onClick={onEditMap} className={buttonChip}>
            Editar mapa
          </button>
        ) : null}
        {snapshot ? (
          <Link href={adminPath(snapshot.office.id)} className={buttonChip}>
            Pessoas
          </Link>
        ) : null}
        <Link href="/avatar" className={buttonChip}>
          Seu avatar
        </Link>
        <button type="button" onClick={() => void logout()} className={buttonChip}>
          Sair
        </button>
      </div>
    </header>
  );
}

interface ZoneStatusProps {
  zone: ZoneDef | null;
  locked: boolean;
  canLock: boolean;
  setZoneLock: OfficeSession['setZoneLock'];
}

function ZoneStatus({ zone, locked, canLock, setZoneLock }: ZoneStatusProps) {
  const [pending, setPending] = useState<'lock' | 'unlock' | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!zone) {
    return (
      <p className="text-xs text-ink-300">
        <span className="sr-only">Onde você está: </span>Fora das salas
      </p>
    );
  }

  const isPrivate = zone.kind === 'PRIVATE';

  async function toggleLock(zoneId: string, lock: boolean) {
    setPending(lock ? 'lock' : 'unlock');
    setError(null);
    try {
      await setZoneLock(zoneId, lock);
    } catch (err) {
      setError(describeError(err, LOCK_MESSAGES));
    } finally {
      setPending(null);
    }
  }

  let lockLabel = locked ? 'Destrancar' : 'Trancar sala';
  if (pending) lockLabel = pending === 'lock' ? 'Trancando…' : 'Destrancando…';

  return (
    <>
      <p className="flex items-center gap-1.5 text-xs text-ink-200">
        <span className="sr-only">Onde você está: </span>
        <span className="font-medium">{zone.name}</span>
        {isPrivate ? (
          <span className="rounded bg-lagoon-500/15 px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide text-lagoon-300 uppercase">
            Privada
          </span>
        ) : null}
        {isPrivate && locked ? (
          <span className="rounded bg-ember-500/15 px-1.5 py-0.5 text-[0.65rem] font-semibold tracking-wide text-ember-300 uppercase">
            Trancada
          </span>
        ) : null}
      </p>
      {isPrivate ? (
        <button
          type="button"
          disabled={!canLock || pending !== null}
          onClick={() => void toggleLock(zone.id, !locked)}
          className={buttonChip}
        >
          <LockIcon open={!locked} />
          {lockLabel}
        </button>
      ) : null}
      {error ? (
        <div className="flex basis-full items-start gap-2 rounded-lg bg-rose-500/10 px-2.5 py-2 text-xs text-rose-100 ring-1 ring-rose-400/40">
          <p role="alert" className="flex-1">
            {error}
          </p>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => setError(null)}
            className="-my-0.5 rounded px-1 leading-none text-rose-200 outline-offset-2 hover:text-rose-50 focus-visible:outline-2 focus-visible:outline-rose-300"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      ) : null}
    </>
  );
}

/** Cadeado em pixel art (12 × 12), aberto ou fechado. */
function LockIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      aria-hidden="true"
      focusable="false"
      className="size-3.5"
      shapeRendering="crispEdges"
    >
      <path
        d={open ? 'M3 1h4v1H4v3H3V1Zm4 1h1v1H7V2Z' : 'M4 1h4v1H4V1Zm-1 1h1v3H3V2Zm5 0h1v3H8V2Z'}
        fill="currentColor"
      />
      <path d="M2 5h8v6H2V5Z" fill="currentColor" />
      <path d="M5 7h2v2H5V7Z" fill="var(--color-ink-900)" />
    </svg>
  );
}
