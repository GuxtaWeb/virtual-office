import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@/components/auth/login-form';
import { textLink } from '@/components/ui';
import { firstParam, registerPath } from '@/lib/routes';

export const metadata: Metadata = { title: 'Entrar' };

/** `next`: para onde voltar depois de entrar (só caminhos internos; ver `safeNextPath`). */
export default async function LoginPage({ searchParams }: PageProps<'/login'>) {
  const next = firstParam((await searchParams).next);
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Entrar</h1>
      <p className="mt-1 mb-6 text-sm text-ink-300">Que bom te ver de novo.</p>
      <LoginForm next={next} />
      <p className="mt-6 text-center text-sm text-ink-300">
        Ainda não tem conta?{' '}
        <Link href={registerPath(next)} className={textLink}>
          Criar conta
        </Link>
      </p>
    </>
  );
}
