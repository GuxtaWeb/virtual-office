'use client';

import Link from 'next/link';
import { useOfficeSession } from '@/features/realtime';

/**
 * STUB do Coordenador. Dono: Frontend (F2-FE-01). Barra sobre o canvas: nome do
 * escritório, status da conexão, zona atual, "Trancar sala"/"Destrancar" numa
 * zona PRIVATE (`setZoneLock`), link para `/avatar` e sair.
 */
export function OfficeHud() {
  const session = useOfficeSession();
  return (
    <header className="pointer-events-auto absolute inset-x-0 top-0 flex items-center gap-3 bg-ink-900/90 px-4 py-2.5 ring-1 ring-ink-800">
      <Link href="/offices" className="text-sm font-medium text-ink-200 hover:text-ink-50">
        <span aria-hidden="true">←</span> Escritórios
      </Link>
      <h1 className="truncate text-sm font-semibold">
        {session.snapshot?.office.name ?? 'Escritório'}
      </h1>
      <span className="ml-auto text-xs text-ink-300">{session.status}</span>
    </header>
  );
}
