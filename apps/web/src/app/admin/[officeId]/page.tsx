import type { Metadata } from 'next';
import { AppHeader } from '@/components/app-header';
import { AdminScreen } from '@/features/admin';

export const metadata: Metadata = { title: 'Pessoas' };

/** Pessoas, convites e nome do escritório. Protegida pelo `SessionGate` do layout raiz. */
export default async function AdminPage({ params }: PageProps<'/admin/[officeId]'>) {
  const { officeId } = await params;
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-10">
        <AdminScreen key={officeId} officeId={officeId} />
      </main>
    </div>
  );
}
