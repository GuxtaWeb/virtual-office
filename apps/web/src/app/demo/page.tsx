import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark } from '@/components/brand';
import { DemoOfficeLoader } from '@/features/office/demo-office-loader';

export const metadata: Metadata = { title: 'Escritório demo' };

/**
 * Demonstração local, sem servidor e sem login: o escritório-modelo com
 * movimento só no navegador. Serve para conhecer o produto antes do cadastro
 * e é o alvo dos testes @smoke.
 */
export default function DemoPage() {
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-ink-800 bg-ink-900 px-4 py-2.5">
        <Link
          href="/"
          className="flex items-center gap-2 rounded-md text-sm font-medium text-ink-200 outline-offset-4 hover:text-ink-50 focus-visible:outline-2 focus-visible:outline-lagoon-400"
        >
          <BrandMark className="size-6" />
          <span aria-hidden="true">←</span> Início
        </Link>
        <span className="h-5 w-px bg-ink-700" aria-hidden="true" />
        <h1 className="truncate text-sm font-semibold">Escritório demo</h1>
        <span className="ml-auto hidden rounded-full bg-ink-800 px-2.5 py-0.5 text-xs text-ink-300 ring-1 ring-ink-700 sm:inline">
          Demonstração local · sem servidor
        </span>
      </header>
      <main className="relative min-h-[420px] flex-1">
        <DemoOfficeLoader />
      </main>
    </div>
  );
}
