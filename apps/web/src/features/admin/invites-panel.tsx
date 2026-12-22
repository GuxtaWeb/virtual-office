'use client';

import type { CreateInviteInput, ErrorCode, InviteDto } from '@vo/shared';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormAlert, FormNotice } from '@/components/form-alert';
import { buttonChip, buttonPrimary, buttonSecondary, inputBase, inputValid } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { invitePath } from '@/lib/routes';
import { describeError } from '@/lib/validation';
import { formatDateTime } from './format';
import { useRefreshOnReturn } from './use-refresh-on-return';

const VALIDITY = [
  { hours: 24, label: '1 dia' },
  { hours: 168, label: '7 dias' },
  { hours: 720, label: '30 dias' },
];
const MAX_USES = [1, 10, 50, 100];
const DEFAULTS: CreateInviteInput = { expiresInHours: 168, maxUses: 10 };

/** Convites que já não valem aparecem até este tanto; o resto, com um clique. */
const ENDED_SHOWN = 5;
const CLOCK_MS = 30_000;

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  FORBIDDEN: 'Seu papel mudou, e você não pode mais cuidar dos convites.',
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

/** 403: deixou de ser dono ou administrador. 404: não faz mais parte do escritório. */
const isAccessLost = (err: unknown) =>
  err instanceof ApiError && (err.code === 'FORBIDDEN' || err.code === 'NOT_FOUND');

type InviteState = 'active' | 'revoked' | 'expired' | 'used-up';

const STATES: Readonly<Record<InviteState, { label: string; style: string }>> = {
  active: { label: 'Ativo', style: 'bg-lagoon-500/15 text-lagoon-300 ring-lagoon-500/30' },
  revoked: { label: 'Revogado', style: 'bg-rose-500/10 text-rose-200 ring-rose-400/30' },
  expired: { label: 'Vencido', style: 'bg-ink-800 text-ink-200 ring-ink-600' },
  'used-up': { label: 'Esgotado', style: 'bg-ink-800 text-ink-200 ring-ink-600' },
};

function stateOf(invite: InviteDto, now: number): InviteState {
  if (invite.revoked) return 'revoked';
  if (Date.parse(invite.expiresAt) <= now) return 'expired';
  if (invite.uses >= invite.maxUses) return 'used-up';
  return 'active';
}

const usesLabel = (n: number) => (n === 1 ? '1 uso' : `${n} usos`);

/** A hora de agora, para um convite passar a "Vencido" com a página aberta. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; invites: InviteDto[] };

interface InvitesPanelProps {
  officeId: string;
  /** A API recusou: quem está vendo deixou de ser dono ou administrador, ou saiu. */
  onAccessLost: () => void;
}

/** Criar convites, copiar o link e revogar. Só para `OWNER` e `ADMIN`. */
export function InvitesPanel({ officeId, onAccessLost }: InvitesPanelProps) {
  const path = `/offices/${encodeURIComponent(officeId)}/invites`;
  const id = useId();
  const now = useNow();
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Descarta uma leitura que começou antes da última mudança feita aqui. */
  const version = useRef(0);
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [input, setInput] = useState(DEFAULTS);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  /** O convite com o link à mostra: um por vez. `fresh` quando acabou de ser criado. */
  const [shown, setShown] = useState<{ id: string; fresh: boolean } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const mine = ++version.current;
    api<InviteDto[]>(path).then(
      (invites) => {
        if (mine === version.current) setList({ kind: 'ready', invites });
      },
      (err: unknown) => {
        if (mine !== version.current) return;
        if (isAccessLost(err)) onAccessLost();
        // Com a lista já na tela, uma falha ao atualizar não a apaga.
        else {
          setList((current) =>
            current.kind === 'ready'
              ? current
              : { kind: 'error', message: describeError(err, MESSAGES) },
          );
        }
      },
    );
  }, [path, onAccessLost]);

  useEffect(() => {
    load();
  }, [load]);
  useRefreshOnReturn(load);

  function change(update: (invites: InviteDto[]) => InviteDto[]) {
    version.current++;
    setList((current) => ({
      kind: 'ready',
      invites: update(current.kind === 'ready' ? current.invites : []),
    }));
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreating(true);
    setNotice(null);
    setError(null);
    try {
      const created = await api<InviteDto>(path, { body: input });
      const hadList = list.kind === 'ready';
      change((invites) => [created, ...invites.filter((i) => i.id !== created.id)]);
      if (!hadList) load();
      setShown({ id: created.id, fresh: true });
      setNotice('Convite criado. Mande o link para quem você quer chamar.');
    } catch (err) {
      setError(describeError(err, MESSAGES));
      if (isAccessLost(err)) onAccessLost();
    } finally {
      setCreating(false);
    }
  }

  async function revoke(invite: InviteDto) {
    if (revokingId) return;
    setRevokingId(invite.id);
    setNotice(null);
    setError(null);
    try {
      await api<void>(`${path}/${encodeURIComponent(invite.id)}`, { method: 'DELETE' });
      change((invites) => invites.map((i) => (i.id === invite.id ? { ...i, revoked: true } : i)));
      setShown((current) => (current?.id === invite.id ? null : current));
      setNotice('Convite revogado. Quem já entrou continua no escritório.');
      // O botão some junto com o convite ativo.
      headingRef.current?.focus();
    } catch (err) {
      setError(describeError(err, { ...MESSAGES, NOT_FOUND: 'Este convite não existe mais.' }));
      // Pode ser o convite que sumiu ou a permissão: reler a lista diz qual.
      if (isAccessLost(err)) load();
    } finally {
      setRevokingId(null);
    }
  }

  const invites = list.kind === 'ready' ? list.invites : [];
  const active = invites.filter((i) => stateOf(i, now) === 'active');
  const ended = invites.filter((i) => stateOf(i, now) !== 'active');
  const visible = [...active, ...(showAll ? ended : ended.slice(0, ENDED_SHOWN))];
  const select = `${inputBase} ${inputValid}`;

  return (
    <section aria-labelledby={`${id}-titulo`}>
      <h2
        id={`${id}-titulo`}
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        Convites
      </h2>
      <p className="mt-1 text-sm text-ink-300">
        Quem tem o link pode entrar como membro. Quem não tem conta cria uma na hora.
      </p>

      <form
        onSubmit={handleCreate}
        className="mt-4 grid gap-4 rounded-xl bg-ink-900 p-4 ring-1 ring-ink-700 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <label htmlFor={`${id}-validade`} className="block text-sm font-medium text-ink-100">
            Validade
          </label>
          <select
            id={`${id}-validade`}
            value={input.expiresInHours}
            onChange={(event) =>
              setInput((current) => ({ ...current, expiresInHours: Number(event.target.value) }))
            }
            className={select}
          >
            {VALIDITY.map(({ hours, label }) => (
              <option key={hours} value={hours}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor={`${id}-limite`} className="block text-sm font-medium text-ink-100">
            Limite de usos
          </label>
          <select
            id={`${id}-limite`}
            value={input.maxUses}
            onChange={(event) =>
              setInput((current) => ({ ...current, maxUses: Number(event.target.value) }))
            }
            className={select}
          >
            {MAX_USES.map((uses) => (
              <option key={uses} value={uses}>
                {usesLabel(uses)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" disabled={creating} className={buttonPrimary}>
          {creating ? 'Criando…' : 'Criar convite'}
        </button>
      </form>

      {error ? (
        <div className="mt-4">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
      {notice ? (
        <div className="mt-4">
          <FormNotice>{notice}</FormNotice>
        </div>
      ) : null}

      <div className="mt-4">
        {list.kind === 'loading' ? (
          <p role="status" className="text-sm text-ink-300">
            Carregando os convites…
          </p>
        ) : null}
        {list.kind === 'error' ? (
          <div className="space-y-3">
            <FormAlert>Não foi possível carregar os convites. {list.message}</FormAlert>
            <button type="button" onClick={load} className={buttonSecondary}>
              Tentar de novo
            </button>
          </div>
        ) : null}
        {list.kind === 'ready' && invites.length === 0 ? (
          <p className="rounded-xl border border-dashed border-ink-700 p-5 text-center text-sm text-ink-300">
            Nenhum convite ainda. Crie um e mande o link.
          </p>
        ) : null}
        {visible.length > 0 ? (
          <ul className="divide-y divide-ink-800 rounded-xl bg-ink-900 ring-1 ring-ink-700">
            {visible.map((invite) => (
              <InviteRow
                key={invite.id}
                invite={invite}
                state={stateOf(invite, now)}
                open={shown?.id === invite.id}
                fresh={shown?.id === invite.id && shown.fresh}
                revoking={revokingId === invite.id}
                onToggleLink={() =>
                  setShown((current) =>
                    current?.id === invite.id ? null : { id: invite.id, fresh: false },
                  )
                }
                onRevoke={() => void revoke(invite)}
              />
            ))}
          </ul>
        ) : null}
        {!showAll && ended.length > ENDED_SHOWN ? (
          <button type="button" onClick={() => setShowAll(true)} className={`${buttonChip} mt-3`}>
            Mostrar os {ended.length} que já não valem
          </button>
        ) : null}
      </div>
    </section>
  );
}

interface InviteRowProps {
  invite: InviteDto;
  state: InviteState;
  open: boolean;
  fresh: boolean;
  revoking: boolean;
  onToggleLink: () => void;
  onRevoke: () => void;
}

function InviteRow({
  invite,
  state,
  open,
  fresh,
  revoking,
  onToggleLink,
  onRevoke,
}: InviteRowProps) {
  const id = useId();
  const isActive = state === 'active';
  const showLink = isActive && open;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div id={`${id}-convite`} className="min-w-0 flex-1 basis-52">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className={`rounded-full px-2.5 py-0.5 text-xs ring-1 ${STATES[state].style}`}>
              {STATES[state].label}
            </span>
            <span className={isActive ? '' : 'text-ink-300'}>
              {invite.uses} de {usesLabel(invite.maxUses)}
            </span>
          </p>
          <p className="mt-1 text-xs text-ink-300">
            {state === 'active' ? `Vale até ${formatDateTime(invite.expiresAt)}` : null}
            {state === 'expired' ? `Venceu em ${formatDateTime(invite.expiresAt)}` : null}
            {state === 'revoked' || state === 'used-up'
              ? `Criado em ${formatDateTime(invite.createdAt)}`
              : null}
          </p>
        </div>
        {isActive ? (
          <div className="flex gap-2">
            <button
              type="button"
              aria-expanded={showLink}
              aria-describedby={`${id}-convite`}
              onClick={onToggleLink}
              className={buttonChip}
            >
              {showLink ? 'Esconder link' : 'Ver link'}
            </button>
            <button
              type="button"
              aria-describedby={`${id}-convite`}
              disabled={revoking}
              onClick={onRevoke}
              className={buttonChip}
            >
              {revoking ? 'Revogando…' : 'Revogar'}
            </button>
          </div>
        ) : null}
      </div>
      {showLink ? <InviteLink token={invite.token} selectOnMount={fresh} /> : null}
    </li>
  );
}

/** Copia para a área de transferência. Fora de https e de localhost ela não existe. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function InviteLink({ token, selectOnMount }: { token: string; selectOnMount: boolean }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const link = `${window.location.origin}${invitePath(token)}`;

  useEffect(() => {
    if (selectOnMount) selectAll(inputRef.current);
  }, [selectOnMount]);

  async function copy() {
    if (await copyText(link)) {
      setStatus('Link copiado.');
      return;
    }
    selectAll(inputRef.current);
    setStatus(
      'Seu navegador não deixou copiar sozinho. O link está selecionado: use Ctrl+C ou o menu de copiar.',
    );
  }

  return (
    <div className="mt-3 space-y-1.5">
      <label htmlFor={`${id}-link`} className="block text-sm font-medium text-ink-100">
        Link do convite
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          ref={inputRef}
          id={`${id}-link`}
          type="text"
          readOnly
          value={link}
          onFocus={(event) => event.target.select()}
          className={`${inputBase} ${inputValid} font-mono text-sm`}
        />
        <button type="button" onClick={() => void copy()} className={`${buttonPrimary} shrink-0`}>
          Copiar link
        </button>
      </div>
      <p role="status" className="min-h-5 text-sm text-ink-200">
        {status}
      </p>
    </div>
  );
}

function selectAll(input: HTMLInputElement | null) {
  input?.focus();
  input?.setSelectionRange(0, input.value.length);
}
