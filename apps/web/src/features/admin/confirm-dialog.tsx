'use client';

import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { FormAlert } from '@/components/form-alert';
import { buttonGhost } from '@/components/ui';

const buttonDanger =
  'inline-flex items-center justify-center rounded-lg bg-rose-500 px-4 py-2.5 text-sm font-semibold text-ink-950 transition-colors hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50 outline-offset-2 focus-visible:outline-2 focus-visible:outline-rose-300';

interface ConfirmDialogProps {
  title: string;
  /** O que acontece se a pessoa confirmar. */
  children: ReactNode;
  confirmLabel: string;
  pendingLabel: string;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  /** O botão que abriu o diálogo: recebe o foco de volta. */
  opener: HTMLElement;
  /** Recebe o foco se o botão sumiu junto (a pessoa removida saiu da lista). */
  fallbackFocus: RefObject<HTMLElement | null>;
}

/**
 * Confirmação num `<dialog>` modal: o navegador prende o foco, deixa o resto da página inerte e
 * traduz o Esc em `cancel`. O foco começa em "Cancelar", para um Enter distraído não confirmar.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  pendingLabel,
  pending,
  error,
  onConfirm,
  onCancel,
  opener,
  fallbackFocus,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    const fallback = fallbackFocus.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return () => {
      dialog?.close();
      (opener.isConnected ? opener : fallback)?.focus();
    };
  }, [opener, fallbackFocus]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
      // O navegador pode fechar sem perguntar (Esc repetido): o estado acompanha.
      onClose={(event) => {
        if (!event.currentTarget.open) onCancel();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-ink-900 p-6 text-ink-50 shadow-2xl ring-1 ring-ink-700 backdrop:bg-ink-950/80"
    >
      <h2 id={`${id}-titulo`} className="text-lg font-semibold break-words">
        {title}
      </h2>
      <div id={`${id}-texto`} className="mt-2 space-y-2 text-sm break-words text-ink-200">
        {children}
      </div>
      {error ? (
        <div className="mt-4">
          <FormAlert>{error}</FormAlert>
        </div>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button
          ref={cancelRef}
          type="button"
          disabled={pending}
          onClick={onCancel}
          className={buttonGhost}
        >
          Cancelar
        </button>
        <button type="button" disabled={pending} onClick={onConfirm} className={buttonDanger}>
          {pending ? pendingLabel : confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
