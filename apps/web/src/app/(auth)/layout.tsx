import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/brand';
import { textLink } from '@/components/ui';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--color-ink-800),var(--color-ink-950)_60%)] px-4 py-12">
      <Wordmark className="mb-8" />
      <main className="w-full max-w-sm rounded-2xl bg-ink-900/90 p-7 shadow-2xl ring-1 ring-ink-700">
        {children}
      </main>
      <p className="mt-6 text-sm text-ink-400">
        Só quer dar uma olhada?{' '}
        <Link href="/demo" className={textLink}>
          Veja o escritório demo
        </Link>
      </p>
    </div>
  );
}
