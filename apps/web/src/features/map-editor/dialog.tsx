'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Pergunta que precisa de resposta. O foco começa no título, e não num botão: nenhuma das
 * respostas é inofensiva a ponto de um Enter distraído valer.
 */
export function Dialog({
  title,
  onCancel,
  children,
  actions,
}: {
  title: string;
  /** Esc. */
  onCancel(): void;
  children: ReactNode;
  actions: ReactNode;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    heading.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto w-full max-w-xl rounded-xl bg-ink-900 p-5 text-ink-200 shadow-2xl ring-1 ring-ink-600 backdrop:bg-ink-950/70"
    >
      <h2
        id={`${id}-titulo`}
        ref={heading}
        tabIndex={-1}
        className="text-base font-semibold text-ink-50 outline-none"
      >
        {title}
      </h2>
      <div id={`${id}-texto`} className="mt-2 text-sm leading-relaxed">
        {children}
      </div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">{actions}</div>
    </dialog>
  );
}
