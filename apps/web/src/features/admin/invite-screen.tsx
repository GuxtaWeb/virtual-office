'use client';

import type { ErrorCode, InvitePreviewDto, OfficeDto } from '@vo/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FormAlert } from '@/components/form-alert';
import { buttonGhost, buttonPrimary, buttonSecondary, textLink } from '@/components/ui';
import { api, ApiError, refreshSession } from '@/lib/api';
import { invitePath, loginPath, officePath, registerPath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { describeError } from '@/lib/validation';
import { formatDateTime } from './format';

type PreviewState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; invite: InvitePreviewDto };

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  UNAUTHORIZED: 'Sua sessão expirou. Entre de novo para aceitar o convite.',
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

/**
 * `/invites/{token}`: o escritório e quem convidou, antes de qualquer login. Entrar é sempre um
 * clique. A página é pública, então ela mesma descobre se há sessão (`bootstrap`), e até saber não
 * oferece nem "Entrar no escritório" nem "Criar conta".
 */
export function InviteScreen({ token }: { token: string }) {
  const bootstrap = useSession((s) => s.bootstrap);
  const [preview, setPreview] = useState<PreviewState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const apiPath = `/invites/${encodeURIComponent(token)}`;

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    let active = true;
    api<InvitePreviewDto>(apiPath, { auth: false }).then(
      (invite) => {
        if (active) setPreview({ kind: 'ready', invite });
      },
      (err: unknown) => {
        if (!active) return;
        setPreview(
          err instanceof ApiError && err.code === 'NOT_FOUND'
            ? { kind: 'missing' }
            : { kind: 'error', message: describeError(err, MESSAGES) },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [apiPath, attempt]);

  async function retry() {
    setPreview({ kind: 'loading' });
    // Com o servidor fora do ar, o `bootstrap` desistiu e tomou a pessoa por visitante.
    const session = useSession.getState();
    if (session.status === 'anonymous') {
      const res = await refreshSession().catch(() => null);
      if (res) session.setAuth(res);
    }
    setAttempt((n) => n + 1);
  }

  if (preview.kind === 'loading') {
    return (
      <p role="status" className="py-8 text-center text-sm text-ink-300">
        Abrindo o convite…
      </p>
    );
  }

  if (preview.kind === 'missing') {
    return (
      <>
        <h1 className="text-2xl font-bold tracking-tight">Convite não encontrado</h1>
        <p className="mt-2 text-sm text-ink-200">
          Confira se o link veio inteiro ou peça outro para quem convidou você.
        </p>
        <OfficesHint />
      </>
    );
  }

  if (preview.kind === 'error') {
    return (
      <>
        <h1 className="mb-4 text-2xl font-bold tracking-tight">Convite</h1>
        <FormAlert>{preview.message}</FormAlert>
        <button
          type="button"
          onClick={() => void retry()}
          className={`${buttonSecondary} mt-4 w-full`}
        >
          Tentar de novo
        </button>
      </>
    );
  }

  return <Invite token={token} apiPath={apiPath} invite={preview.invite} />;
}

interface InviteProps {
  token: string;
  apiPath: string;
  invite: InvitePreviewDto;
}

function Invite({ token, apiPath, invite }: InviteProps) {
  const router = useRouter();
  const status = useSession((s) => s.status);
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  const [entering, setEntering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Por que o convite não vale: do que a prévia diz ou da recusa ao tentar entrar. */
  const [refusal, setRefusal] = useState(() => (invite.valid ? null : reasonFromPreview(invite)));

  async function enter() {
    if (entering) return;
    setEntering(true);
    setError(null);
    try {
      const office = await api<OfficeDto>(`${apiPath}/accept`, { method: 'POST' });
      // O botão fica em "Entrando…" até a página trocar.
      router.replace(officePath(office.id));
    } catch (err) {
      setEntering(false);
      if (err instanceof ApiError && err.code === 'INVITE_INVALID') setRefusal(err.message);
      else setError(describeError(err, MESSAGES));
    }
  }

  const next = invitePath(token);

  return (
    <>
      <p className="text-sm break-words text-ink-300">
        {refusal ? 'Convite para' : `${invite.invitedBy} convidou você para`}
      </p>
      <h1 className="mt-1 text-2xl font-bold tracking-tight break-words">{invite.officeName}</h1>

      {refusal ? (
        <>
          <p role="alert" className="mt-4 text-sm break-words text-ink-100">
            {refusal} Peça um link novo para {invite.invitedBy}.
          </p>
          <OfficesHint />
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-300">
            O convite vale até {formatDateTime(invite.expiresAt)}.
          </p>
          <div className="mt-6 space-y-3">
            {error ? <FormAlert>{error}</FormAlert> : null}
            {status === 'loading' ? (
              <p role="status" className="py-2.5 text-center text-sm text-ink-300">
                Carregando sua sessão…
              </p>
            ) : null}
            {status === 'authenticated' ? (
              <>
                <p className="text-sm break-words text-ink-200">
                  Você vai entrar como {user?.displayName}.
                </p>
                <button
                  type="button"
                  disabled={entering}
                  onClick={() => void enter()}
                  className={`${buttonPrimary} w-full`}
                >
                  {entering ? 'Entrando…' : 'Entrar no escritório'}
                </button>
                <button
                  type="button"
                  disabled={entering}
                  onClick={() => void logout()}
                  className={`${buttonGhost} w-full`}
                >
                  Usar outra conta
                </button>
              </>
            ) : null}
            {status === 'anonymous' ? (
              <>
                <p className="text-sm text-ink-200">
                  Para entrar, você precisa de uma conta. Depois, voltamos para este convite.
                </p>
                <button
                  type="button"
                  onClick={() => router.push(registerPath(next))}
                  className={`${buttonPrimary} w-full`}
                >
                  Criar conta
                </button>
                <button
                  type="button"
                  onClick={() => router.push(loginPath(next))}
                  className={`${buttonSecondary} w-full`}
                >
                  Já tenho conta
                </button>
              </>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}

/** A prévia só diz que não vale; o prazo separa "venceu" do resto. */
function reasonFromPreview(invite: InvitePreviewDto): string {
  return Date.parse(invite.expiresAt) <= Date.now()
    ? `Este convite venceu em ${formatDateTime(invite.expiresAt)}.`
    : 'Este convite foi cancelado ou já foi usado por todas as pessoas que podiam entrar com ele.';
}

function OfficesHint() {
  return (
    <p className="mt-6 text-sm text-ink-300">
      Já faz parte do escritório?{' '}
      <Link href="/offices" className={textLink}>
        Abra os seus escritórios
      </Link>
    </p>
  );
}
