import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark } from '@/components/brand';
import { DemoOfficeLoader } from '@/features/office/demo-office-loader';

interface OfficePageProps {
  params: Promise<{ officeId: string }>;
}

function officeName(officeId: string): string {
  return officeId === 'demo' ? 'Escritório demo' : `Escritório ${officeId.slice(0, 40)}`;
}

export async function generateMetadata({ params }: OfficePageProps): Promise<Metadata> {
  const { officeId } = await params;
  return { title: officeName(officeId) };
}

/**
 * Fase 1: qualquer `officeId` abre a demonstração local. Na Fase 2 esta página
 * compõe `OfficeSessionProvider`, `OfficeView`, `OfficeHud` e `ChatPanel`.
 */
export default async function OfficePage({ params }: OfficePageProps) {
  const { officeId } = await params;
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center gap-3 border-b border-ink-800 bg-ink-900 px-4 py-2.5">
        <Link
          href="/offices"
          className="flex items-center gap-2 rounded-md text-sm font-medium text-ink-200 outline-offset-4 hover:text-ink-50 focus-visible:outline-2 focus-visible:outline-lagoon-400"
        >
          <BrandMark className="size-6" />
          <span aria-hidden="true">←</span> Escritórios
        </Link>
        <span className="h-5 w-px bg-ink-700" aria-hidden="true" />
        <h1 className="truncate text-sm font-semibold">{officeName(officeId)}</h1>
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
