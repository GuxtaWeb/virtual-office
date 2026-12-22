'use client';

import type { ErrorCode, MemberDto, OfficeDetailDto } from '@vo/shared';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FormAlert } from '@/components/form-alert';
import { buttonPrimary, buttonSecondary, textLink } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { officePath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { describeError } from '@/lib/validation';
import { InvitesPanel } from './invites-panel';
import { MembersPanel } from './members-panel';
import { OfficePanel } from './office-panel';
import { useRefreshOnReturn } from './use-refresh-on-return';

type ScreenState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  /** 404: `was` diz se a pessoa fazia parte até agora há pouco. */
  | { kind: 'outside'; was: boolean }
  | { kind: 'ready'; officeName: string; members: MemberDto[] };

const LOAD_MESSAGES: Partial<Record<ErrorCode, string>> = {
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

const isOutside = (err: unknown) => err instanceof ApiError && err.code === 'NOT_FOUND';

/**
 * `/admin/{officeId}`: pessoas, convites e nome do escritório, para todo membro, com o que o papel
 * de cada um permite. Quem decide é a API; aqui só não se oferece o que ela recusaria. O papel de
 * quem vê sai da lista de membros, então recarregá-la atualiza também o que a página oferece.
 */
export function AdminScreen({ officeId }: { officeId: string }) {
  const selfId = useSession((s) => s.user?.id ?? null);
  const [state, setState] = useState<ScreenState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [accessLost, setAccessLost] = useState(false);
  /** Descarta uma leitura que começou antes da última mudança feita aqui. */
  const version = useRef(0);
  const base = `/offices/${encodeURIComponent(officeId)}`;

  useEffect(() => {
    let active = true;
    Promise.all([api<OfficeDetailDto>(base), api<MemberDto[]>(`${base}/members`)]).then(
      ([office, members]) => {
        if (active) setState({ kind: 'ready', officeName: office.name, members });
      },
      (err: unknown) => {
        if (!active) return;
        setState(
          isOutside(err)
            ? { kind: 'outside', was: false }
            : { kind: 'error', message: describeError(err, LOAD_MESSAGES) },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [base, attempt]);

  const refresh = useCallback(() => {
    const mine = ++version.current;
    api<MemberDto[]>(`${base}/members`).then(
      (members) => {
        if (mine !== version.current) return;
        setState((current) => (current.kind === 'ready' ? { ...current, members } : current));
      },
      (err: unknown) => {
        // Sem rede, a lista que está na tela continua valendo.
        if (mine !== version.current || !isOutside(err)) return;
        setState((current) =>
          current.kind === 'ready' ? { kind: 'outside', was: true } : current,
        );
      },
    );
  }, [base]);
  useRefreshOnReturn(refresh);

  const handleAccessLost = useCallback(() => {
    setAccessLost(true);
    refresh();
  }, [refresh]);

  if (state.kind === 'loading') {
    return (
      <>
        <Title />
        <p role="status" className="mt-6 text-sm text-ink-300">
          Carregando as pessoas…
        </p>
      </>
    );
  }

  if (state.kind === 'error') {
    return (
      <>
        <Title />
        <div className="mt-6 space-y-4">
          <FormAlert>Não foi possível carregar as pessoas. {state.message}</FormAlert>
          <button
            type="button"
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
            className={buttonSecondary}
          >
            Tentar de novo
          </button>
        </div>
      </>
    );
  }

  if (state.kind === 'outside') {
    return (
      <>
        <Title />
        <div className="mt-6 space-y-5">
          <p role="alert" className="text-ink-200">
            {state.was
              ? 'Você não faz mais parte deste escritório.'
              : 'Este escritório não existe ou você não faz parte dele.'}
          </p>
          <Link href="/offices" className={buttonPrimary}>
            Ir para os seus escritórios
          </Link>
        </div>
      </>
    );
  }

  const { officeName, members } = state;
  const role = members.find((m) => m.userId === selfId)?.role ?? 'MEMBER';
  const manages = role !== 'MEMBER';

  return (
    <>
      <Link href="/offices" className={`${textLink} text-sm`}>
        <span aria-hidden="true">←</span> Escritórios
      </Link>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Title />
          <p className="mt-1 break-words text-ink-300">{officeName}</p>
        </div>
        <Link href={officePath(officeId)} className={buttonSecondary}>
          Abrir o escritório
        </Link>
      </div>

      {accessLost && !manages ? <AccessLostAlert /> : null}

      <div className="mt-8 space-y-10">
        <MembersPanel
          officeId={officeId}
          officeName={officeName}
          members={members}
          selfId={selfId ?? ''}
          role={role}
          onChange={(update) => {
            version.current++;
            setState((current) =>
              current.kind === 'ready' ? { ...current, members: update(current.members) } : current,
            );
          }}
          onStale={refresh}
        />
        {manages ? (
          <>
            <InvitesPanel officeId={officeId} onAccessLost={handleAccessLost} />
            <OfficePanel
              officeId={officeId}
              name={officeName}
              onRenamed={(name) =>
                setState((current) =>
                  current.kind === 'ready' ? { ...current, officeName: name } : current,
                )
              }
              onAccessLost={handleAccessLost}
            />
          </>
        ) : null}
      </div>
    </>
  );
}

function Title() {
  return <h1 className="text-3xl font-bold tracking-tight">Pessoas</h1>;
}

/** A parte da página onde a pessoa estava sumiu: o foco vem para a explicação, no topo. */
function AccessLostAlert() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="mt-6 outline-none">
      <FormAlert>
        Seu papel mudou, e você não pode mais fazer isso. A página foi atualizada.
      </FormAlert>
    </div>
  );
}
