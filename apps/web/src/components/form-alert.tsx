import type { ReactNode } from 'react';

/** Erro geral de um formulário, anunciado pelos leitores de tela. */
export function FormAlert({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="rounded-lg bg-rose-500/10 px-3.5 py-3 text-sm text-rose-100 ring-1 ring-rose-400/40"
    >
      {children}
    </div>
  );
}

/** Aviso neutro no topo de um formulário (ex.: sessão expirada). */
export function FormNotice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="rounded-lg bg-lagoon-500/10 px-3.5 py-3 text-sm text-ink-100 ring-1 ring-lagoon-400/30"
    >
      {children}
    </p>
  );
}
