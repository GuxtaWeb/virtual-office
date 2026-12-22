'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { isProtectedPath } from '@/lib/routes';
import { RequireSession } from './require-session';

/**
 * Fica no layout raiz e aplica o `RequireSession` às rotas protegidas
 * (`PROTECTED_PATH_PREFIXES`: escritórios, avatar e administração), inclusive as
 * de outros agentes, como `/avatar`. Páginas públicas passam direto, sem chamar a API.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (!isProtectedPath(pathname)) return <>{children}</>;
  return <RequireSession>{children}</RequireSession>;
}
