import type { Metadata } from 'next';
import Link from 'next/link';
import { Field } from '@/components/field';
import { PlaceholderForm } from '@/components/placeholder-form';
import { textLink } from '@/components/ui';

export const metadata: Metadata = { title: 'Entrar' };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Entrar</h1>
      <p className="mt-1 mb-6 text-sm text-ink-300">Que bom te ver de novo.</p>
      <PlaceholderForm submitLabel="Entrar">
        <Field label="E-mail" name="email" type="email" autoComplete="email" maxLength={254} />
        <Field
          label="Senha"
          name="password"
          type="password"
          autoComplete="current-password"
          maxLength={128}
        />
      </PlaceholderForm>
      <p className="text-center text-sm text-ink-300">
        Ainda não tem conta?{' '}
        <Link href="/register" className={textLink}>
          Criar conta
        </Link>
      </p>
    </>
  );
}
