'use client';

import Link from 'next/link';
import { useSession } from '@/lib/session-store';
import { buttonGhost, buttonPrimary } from './ui';

/**
 * Navegação da conta na página inicial. Não chama o `bootstrap` (seria um
 * refresh a cada visita): com a sessão já na memória (ex.: voltando de
 * `/offices`), leva aos escritórios; senão, "Criar conta" e "Entrar", e o
 * `/login` encaminha quem ainda tem o cookie de refresh válido.
 *
 * O teste @smoke espera um único link com "Entrar" nesta página.
 */
export function AccountNav() {
  const authenticated = useSession((s) => s.status === 'authenticated');
  return (
    <nav aria-label="Conta" className="flex items-center gap-2">
      {authenticated ? (
        <Link href="/offices" className={buttonPrimary}>
          Meus escritórios
        </Link>
      ) : (
        <>
          <Link href="/register" className={buttonGhost}>
            Criar conta
          </Link>
          <Link href="/login" className={buttonPrimary}>
            Entrar
          </Link>
        </>
      )}
    </nav>
  );
}
