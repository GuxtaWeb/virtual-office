'use client';

import Link from 'next/link';
import { useSession } from '@/lib/session-store';
import { Wordmark } from './brand';
import { buttonGhost } from './ui';

/** Inicial do nome para o selo (conta grafemas simples, não unidades UTF-16). */
function initialOf(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
}

/**
 * Cabeçalho das telas com sessão: marca, quem está na conta, "Seu avatar" e
 * "Sair". Depois do "Sair", o `RequireSession` leva para `/login`.
 */
export function AppHeader() {
  const user = useSession((s) => s.user);
  const logout = useSession((s) => s.logout);
  return (
    <header className="border-b border-ink-800 bg-ink-950/60">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-6 py-3">
        <Wordmark />
        <nav aria-label="Sua conta" className="flex items-center gap-1 sm:gap-2">
          {user ? (
            <span className="mr-1 hidden items-center gap-2 text-sm text-ink-200 sm:inline-flex">
              <span
                aria-hidden="true"
                className="grid size-7 place-items-center rounded-full bg-lagoon-600/40 text-xs font-bold text-lagoon-300 ring-1 ring-lagoon-500/40"
              >
                {initialOf(user.displayName)}
              </span>
              <span>{user.displayName}</span>
            </span>
          ) : null}
          <Link href="/avatar" className={buttonGhost}>
            Seu avatar
          </Link>
          <button type="button" onClick={() => void logout()} className={buttonGhost}>
            Sair
          </button>
        </nav>
      </div>
    </header>
  );
}
