'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSession, type SessionStatus } from '@/lib/session-store';

/**
 * Nas telas de login e cadastro: faz o `bootstrap` e, havendo sessão (já
 * existente ou recém-criada pelo formulário), vai para `target`, que já deve
 * ser um caminho interno (`safeNextPath`).
 */
export function useAuthRedirect(target: string): SessionStatus {
  const status = useSession((s) => s.status);
  const bootstrap = useSession((s) => s.bootstrap);
  const router = useRouter();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (status === 'authenticated') router.replace(target);
  }, [status, target, router]);

  return status;
}
