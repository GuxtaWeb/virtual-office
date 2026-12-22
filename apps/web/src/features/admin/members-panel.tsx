'use client';

import type { ErrorCode, MemberDto, OfficeRole, UpdateMemberInput } from '@vo/shared';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { FormAlert, FormNotice } from '@/components/form-alert';
import { buttonChip, buttonSecondary, inputBase, inputValid } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/office-labels';
import { AFTER_LOGIN_PATH } from '@/lib/routes';
import { describeError } from '@/lib/validation';
import { ConfirmDialog } from './confirm-dialog';
import { formatDate } from './format';
import { MemberAvatar } from './member-avatar';

const ROLE_STYLES: Readonly<Record<OfficeRole, string>> = {
  OWNER: 'bg-ember-500/15 text-ember-300 ring-ember-500/30',
  ADMIN: 'bg-lagoon-500/15 text-lagoon-300 ring-lagoon-500/30',
  MEMBER: 'bg-ink-800 text-ink-200 ring-ink-600',
};

const ACTION_MESSAGES: Partial<Record<ErrorCode, string>> = {
  FORBIDDEN: 'Os papéis mudaram, e você não pode mais fazer isso. A lista foi atualizada.',
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

/** A API recusou por causa do que mudou desde que a lista foi lida. */
function isStale(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'FORBIDDEN' || err.code === 'NOT_FOUND');
}

interface MembersPanelProps {
  officeId: string;
  officeName: string;
  members: MemberDto[];
  selfId: string;
  role: OfficeRole;
  /** Troca a lista na tela depois de uma mudança que a API aceitou. */
  onChange: (update: (members: MemberDto[]) => MemberDto[]) => void;
  /** Relê a lista: a API recusou porque ela mudou. */
  onStale: () => void;
}

type Message = { kind: 'notice' | 'alert'; text: string };
type Confirming = { member: MemberDto; opener: HTMLElement };

/** Quem faz parte do escritório, com o que o papel de quem vê permite fazer com cada um. */
export function MembersPanel({
  officeId,
  officeName,
  members,
  selfId,
  role,
  onChange,
  onStale,
}: MembersPanelProps) {
  const router = useRouter();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [changing, setChanging] = useState<{ userId: string; role: OfficeRole } | null>(null);
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [removing, setRemoving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const leaving = confirming?.member.userId === selfId;

  const memberPath = (userId: string) =>
    `/offices/${encodeURIComponent(officeId)}/members/${encodeURIComponent(userId)}`;

  function refuse(member: MemberDto, err: unknown) {
    const text = describeError(err, {
      ...ACTION_MESSAGES,
      NOT_FOUND: `${member.displayName} já não faz parte do escritório. A lista foi atualizada.`,
    });
    setMessage({ kind: 'alert', text });
    if (isStale(err)) onStale();
  }

  async function changeRole(member: MemberDto, next: UpdateMemberInput['role']) {
    if (changing) return;
    setChanging({ userId: member.userId, role: next });
    setMessage(null);
    try {
      const updated = await api<MemberDto>(memberPath(member.userId), {
        method: 'PATCH',
        body: { role: next } satisfies UpdateMemberInput,
      });
      onChange((list) => list.map((m) => (m.userId === updated.userId ? updated : m)));
      setMessage({
        kind: 'notice',
        text: `${updated.displayName} agora é ${ROLE_LABELS[updated.role]}.`,
      });
    } catch (err) {
      refuse(member, err);
    } finally {
      setChanging(null);
    }
  }

  function ask(member: MemberDto, opener: HTMLElement) {
    setMessage(null);
    setDialogError(null);
    setConfirming({ member, opener });
  }

  async function confirmRemoval({ member }: Confirming) {
    if (removing) return;
    setRemoving(true);
    setDialogError(null);
    try {
      await api<void>(memberPath(member.userId), { method: 'DELETE' });
    } catch (err) {
      const alreadyOut = leaving && err instanceof ApiError && err.code === 'NOT_FOUND';
      if (!alreadyOut) {
        setRemoving(false);
        if (isStale(err)) {
          setConfirming(null);
          refuse(member, err);
        } else {
          setDialogError(describeError(err, ACTION_MESSAGES));
        }
        return;
      }
    }
    if (leaving) {
      // O diálogo fica em "Saindo…" até a página trocar.
      router.replace(AFTER_LOGIN_PATH);
      return;
    }
    setRemoving(false);
    setConfirming(null);
    onChange((list) => list.filter((m) => m.userId !== member.userId));
    setMessage({ kind: 'notice', text: `${member.displayName} foi removido do escritório.` });
  }

  const self = members.find((m) => m.userId === selfId);

  return (
    <section aria-labelledby="membros-titulo">
      <h2
        id="membros-titulo"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        Membros <span className="font-normal text-ink-300">({members.length})</span>
      </h2>
      {role === 'OWNER' ? (
        <p className="mt-1 text-sm text-ink-300">
          Administradores convidam e removem membros, editam o mapa e mudam o nome do escritório.
        </p>
      ) : null}

      {message ? (
        <div className="mt-4">
          {message.kind === 'alert' ? (
            <FormAlert>{message.text}</FormAlert>
          ) : (
            <FormNotice>{message.text}</FormNotice>
          )}
        </div>
      ) : null}

      <ul className="mt-4 divide-y divide-ink-800 rounded-xl bg-ink-900 ring-1 ring-ink-700">
        {members.map((member) => {
          const isSelf = member.userId === selfId;
          const canChangeRole = role === 'OWNER' && member.role !== 'OWNER';
          const canRemove =
            !isSelf &&
            (role === 'OWNER'
              ? member.role !== 'OWNER'
              : role === 'ADMIN' && member.role === 'MEMBER');
          const shownRole = changing?.userId === member.userId ? changing.role : member.role;
          return (
            <li key={member.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <MemberAvatar appearance={member.avatar} />
              <div className="min-w-0 flex-1 basis-28">
                <p className="font-medium break-words">
                  <span>{member.displayName}</span>
                  {isSelf ? <span className="font-normal text-ink-300"> (você)</span> : null}
                </p>
                <p className="text-xs text-ink-300">Desde {formatDate(member.joinedAt)}</p>
              </div>
              {/* Juntos: sem espaço ao lado do nome, descem os dois para a linha de baixo. */}
              <div className="ml-auto flex shrink-0 items-center gap-3">
                {canChangeRole ? (
                  <select
                    aria-label={`Papel de ${member.displayName}`}
                    aria-busy={changing?.userId === member.userId}
                    value={shownRole}
                    onChange={(event) =>
                      void changeRole(member, event.target.value as UpdateMemberInput['role'])
                    }
                    className={`${inputBase} ${inputValid} w-auto! py-1.5! text-sm`}
                  >
                    <option value="ADMIN">{ROLE_LABELS.ADMIN}</option>
                    <option value="MEMBER">{ROLE_LABELS.MEMBER}</option>
                  </select>
                ) : (
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${ROLE_STYLES[member.role]}`}
                  >
                    {ROLE_LABELS[member.role]}
                  </span>
                )}
                {canRemove ? (
                  <button
                    type="button"
                    aria-label={`Remover ${member.displayName}`}
                    onClick={(event) => ask(member, event.currentTarget)}
                    className={buttonChip}
                  >
                    Remover
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {self && self.role !== 'OWNER' ? (
        <button
          type="button"
          onClick={(event) => ask(self, event.currentTarget)}
          className={`${buttonSecondary} mt-4`}
        >
          Sair do escritório
        </button>
      ) : null}

      {confirming ? (
        <ConfirmDialog
          title={leaving ? 'Sair do escritório?' : `Remover ${confirming.member.displayName}?`}
          confirmLabel={leaving ? 'Sair' : 'Remover'}
          pendingLabel={leaving ? 'Saindo…' : 'Removendo…'}
          pending={removing}
          error={dialogError}
          onConfirm={() => void confirmRemoval(confirming)}
          onCancel={() => setConfirming(null)}
          opener={confirming.opener}
          fallbackFocus={headingRef}
        >
          {leaving ? (
            <p>
              Você perde o acesso a “{officeName}” na hora. Para voltar, vai precisar de um convite.
            </p>
          ) : (
            <>
              <p>
                {confirming.member.displayName} perde o acesso a “{officeName}” na hora, mesmo que
                esteja lá dentro agora.
              </p>
              <p>Quem tem um link de convite ativo ainda pode voltar por ele.</p>
            </>
          )}
        </ConfirmDialog>
      ) : null}
    </section>
  );
}
