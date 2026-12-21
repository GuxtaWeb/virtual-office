import Link from 'next/link';
import { BrandMark } from '@/components/brand';
import { buttonPrimary } from '@/components/ui';

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <BrandMark className="size-12" />
      <h1 className="text-2xl font-bold">Página não encontrada</h1>
      <p className="max-w-sm text-ink-300">Esse endereço não leva a nenhum lugar do escritório.</p>
      <Link href="/" className={buttonPrimary}>
        Voltar para o início
      </Link>
    </main>
  );
}
