import type { Metadata } from 'next';
import { AppHeader } from '@/components/app-header';
import { OfficesScreen } from '@/components/offices/offices-screen';

export const metadata: Metadata = { title: 'Escritórios' };

/** Protegida pelo `SessionGate` do layout raiz: só aparece com sessão. */
export default function OfficesPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
        <OfficesScreen />
      </main>
    </div>
  );
}
