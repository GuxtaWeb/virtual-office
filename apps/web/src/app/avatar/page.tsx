import type { Metadata } from 'next';
import Link from 'next/link';
import { AvatarEditor } from '@/features/avatar-editor';

export const metadata: Metadata = { title: 'Seu avatar' };

export default function AvatarPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-4xl space-y-6 p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">Seu avatar</h1>
        <Link href="/offices" className="text-sm text-lagoon-300 hover:text-lagoon-200">
          Voltar aos escritórios
        </Link>
      </header>
      <AvatarEditor />
    </main>
  );
}
