'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { buttonPrimary, textLink } from './ui';

/**
 * Formulário da Fase 1: tem o layout final, mas ainda não fala com a API.
 * O envio é interceptado no cliente; `method="post"` evita que, sem JS, a
 * senha vá parar na URL.
 */
export function PlaceholderForm({
  submitLabel,
  children,
}: {
  submitLabel: string;
  children: ReactNode;
}) {
  const [submitted, setSubmitted] = useState(false);
  return (
    <form
      method="post"
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
    >
      {children}
      <button type="submit" className={`${buttonPrimary} w-full`}>
        {submitLabel}
      </button>
      <p role="status" aria-live="polite" className="min-h-10 text-sm text-ink-300">
        {submitted ? (
          <>
            As contas chegam na próxima fase. Por enquanto, explore o{' '}
            <Link href="/offices/demo" className={textLink}>
              escritório de demonstração
            </Link>
            .
          </>
        ) : null}
      </p>
    </form>
  );
}
