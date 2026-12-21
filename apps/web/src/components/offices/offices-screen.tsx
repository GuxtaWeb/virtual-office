'use client';

import type { ErrorCode, OfficeDto } from '@vo/shared';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { describeError } from '@/lib/validation';
import { FormNotice } from '../form-alert';
import { buttonPrimary, buttonSecondary } from '../ui';
import { CreateOfficeForm } from './create-office-form';
import { OfficeCard } from './office-card';

type ListState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; offices: OfficeDto[] };

const LOAD_MESSAGES: Partial<Record<ErrorCode, string>> = {
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
  RATE_LIMITED: 'Muitas tentativas. Espere um pouco e tente de novo.',
};

/** `/offices`: os escritórios de que a pessoa é membro (`GET /offices`) e "Criar escritório". */
export function OfficesScreen() {
  const [list, setList] = useState<ListState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const formId = useId();

  useEffect(() => {
    let active = true;
    api<OfficeDto[]>('/offices').then(
      (offices) => {
        if (active) setList({ kind: 'ready', offices });
      },
      (err: unknown) => {
        if (active) setList({ kind: 'error', message: describeError(err, LOAD_MESSAGES) });
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  function reload() {
    setList({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }

  function closeForm() {
    setCreating(false);
    toggleRef.current?.focus();
  }

  function handleCreated(created: OfficeDto) {
    closeForm();
    setNotice(`Escritório “${created.name}” criado.`);
    if (list.kind === 'ready') {
      const others = list.offices.filter((o) => o.id !== created.id);
      setList({ kind: 'ready', offices: [created, ...others] });
    } else {
      reload();
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Seus escritórios</h1>
          <p className="mt-1 text-ink-300">Escolha um escritório para entrar.</p>
        </div>
        <button
          ref={toggleRef}
          type="button"
          aria-expanded={creating}
          aria-controls={creating ? formId : undefined}
          onClick={() => {
            setCreating((open) => !open);
            setNotice(null);
          }}
          className={creating ? buttonSecondary : buttonPrimary}
        >
          Criar escritório
        </button>
      </div>

      {creating ? (
        <section
          id={formId}
          aria-label="Novo escritório"
          className="mt-6 max-w-md rounded-xl bg-ink-900 p-5 ring-1 ring-ink-700"
        >
          <CreateOfficeForm onCreated={handleCreated} onCancel={closeForm} />
        </section>
      ) : null}

      {notice ? (
        <div className="mt-6 max-w-md">
          <FormNotice>{notice}</FormNotice>
        </div>
      ) : null}

      <div className="mt-8">
        <OfficeList state={list} onRetry={reload} />
      </div>
    </>
  );
}

function OfficeList({ state, onRetry }: { state: ListState; onRetry: () => void }) {
  if (state.kind === 'loading') {
    return (
      <>
        <p role="status" className="sr-only">
          Carregando seus escritórios…
        </p>
        <div aria-hidden="true" className="grid gap-4 sm:grid-cols-2">
          {[0, 1].map((key) => (
            <div
              key={key}
              className="h-40 animate-pulse rounded-xl bg-ink-900 ring-1 ring-ink-800 motion-reduce:animate-none"
            />
          ))}
        </div>
      </>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="rounded-xl bg-rose-500/10 p-5 ring-1 ring-rose-400/40">
        <div role="alert">
          <p className="font-semibold text-rose-100">Não foi possível carregar seus escritórios.</p>
          <p className="mt-1 text-sm text-rose-100/80">{state.message}</p>
        </div>
        <button type="button" onClick={onRetry} className={`${buttonSecondary} mt-4`}>
          Tentar de novo
        </button>
      </div>
    );
  }

  if (state.offices.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-ink-700 p-8 text-center">
        <p className="font-semibold">Você ainda não está em nenhum escritório.</p>
        <p className="mt-1 text-sm text-ink-300">
          Crie o seu no botão “Criar escritório” e chame o time.
        </p>
      </div>
    );
  }

  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {state.offices.map((office) => (
        <OfficeCard key={office.id} office={office} />
      ))}
    </ul>
  );
}
