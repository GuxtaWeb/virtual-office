'use client';

import { useEffect } from 'react';
import { buttonPrimary } from '@/components/ui';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-bold">Algo deu errado</h1>
      <p className="max-w-sm text-ink-300">
        Tivemos um problema para mostrar esta página. Tente de novo.
      </p>
      <button type="button" onClick={() => retry()} className={buttonPrimary}>
        Tentar de novo
      </button>
    </main>
  );
}
