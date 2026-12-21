'use client';

import type { ReactNode } from 'react';

/**
 * STUB do Coordenador. Dono: Frontend (F2-FE-01). Faz o `bootstrap` da sessão,
 * mostra "carregando" enquanto `useSession().status` é `loading`, manda quem
 * não tem sessão para `/login?next=<rota atual>` e só então renderiza os filhos
 * (o `OfficeSessionProvider` precisa do access token para abrir o socket).
 */
export function RequireSession({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
