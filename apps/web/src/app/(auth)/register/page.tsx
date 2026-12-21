import type { Metadata } from 'next';
import Link from 'next/link';
import { RegisterForm } from '@/components/auth/register-form';
import { textLink } from '@/components/ui';
import { firstParam, loginPath } from '@/lib/routes';

export const metadata: Metadata = { title: 'Criar conta' };

/** `next`: para onde ir depois do cadastro (só caminhos internos; ver `safeNextPath`). */
export default async function RegisterPage({ searchParams }: PageProps<'/register'>) {
  const next = firstParam((await searchParams).next);
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Criar conta</h1>
      <p className="mt-1 mb-6 text-sm text-ink-300">
        Você ganha um escritório só seu para chamar o time.
      </p>
      <RegisterForm next={next} />
      <p className="mt-6 text-center text-sm text-ink-300">
        Já tem conta?{' '}
        <Link href={loginPath(next)} className={textLink}>
          Entrar
        </Link>
      </p>
    </>
  );
}
