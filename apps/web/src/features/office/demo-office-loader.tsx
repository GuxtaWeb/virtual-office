'use client';

import dynamic from 'next/dynamic';

/** O jogo só existe no navegador: o módulo nem entra no render do servidor. */
const DemoOffice = dynamic(() => import('./demo-office'), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center">
      <p className="rounded-lg bg-ink-900/90 px-4 py-2 text-sm text-ink-200 ring-1 ring-ink-700">
        Carregando o escritório…
      </p>
    </div>
  ),
});

export function DemoOfficeLoader() {
  return <DemoOffice />;
}
