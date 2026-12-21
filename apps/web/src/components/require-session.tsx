'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { loginPath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { SessionLoading } from './session-loading';

/**
 * Só renderiza os filhos com sessão. Faz o `bootstrap`, mostra a espera e manda
 * quem não tem sessão para `/login?next=<rota atual>`. Depois de "Sair", vai para
 * `/login` sem `next`. O `OfficeSessionProvider` dentro dele já encontra o access
 * token em memória.
 */
export function RequireSession({ children }: { children: ReactNode }) {
  const status = useSession((s) => s.status);
  const endedBy = useSession((s) => s.endedBy);
  const bootstrap = useSession((s) => s.bootstrap);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (status !== 'anonymous') return;
    router.replace(endedBy === 'logout' ? loginPath() : loginPath(currentPath(pathname)));
  }, [status, endedBy, pathname, router]);

  if (status !== 'authenticated') {
    return (
      <SessionLoading
        message={status === 'anonymous' ? 'Indo para a tela de login…' : 'Carregando sua sessão…'}
      />
    );
  }
  return <>{children}</>;
}

/** Rota atual com a query (o `usePathname` não traz a query; ela vem da barra de endereço). */
function currentPath(pathname: string): string {
  const { location } = window;
  return location.pathname === pathname ? `${pathname}${location.search}` : pathname;
}
