import type { Metadata } from 'next';
import { Wordmark } from '@/components/brand';
import { InviteScreen } from '@/features/admin';

export const metadata: Metadata = {
  title: 'Convite',
  // O endereço é a chave do escritório: fora dos buscadores e do cabeçalho `Referer`.
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/** O link que a pessoa convidada abre. Pública: funciona sem sessão. */
export default async function InvitePage({ params }: PageProps<'/invites/[token]'>) {
  const { token } = await params;
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-ink-800),var(--color-ink-950)_60%)] px-4 py-12">
      <Wordmark className="mb-8" />
      <main className="w-full max-w-sm rounded-2xl bg-ink-900/90 p-7 shadow-2xl ring-1 ring-ink-700">
        <InviteScreen key={token} token={token} />
      </main>
    </div>
  );
}
