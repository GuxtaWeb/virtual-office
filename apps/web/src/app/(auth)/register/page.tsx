import type { Metadata } from 'next';
import Link from 'next/link';
import { Field } from '@/components/field';
import { PlaceholderForm } from '@/components/placeholder-form';
import { textLink } from '@/components/ui';

export const metadata: Metadata = { title: 'Criar conta' };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Criar conta</h1>
      <p className="mt-1 mb-6 text-sm text-ink-300">
        Você ganha um escritório só seu para chamar o time.
      </p>
      <PlaceholderForm submitLabel="Criar conta">
        <Field
          label="Nome de exibição"
          name="displayName"
          autoComplete="nickname"
          minLength={2}
          maxLength={32}
          hint="Aparece sobre o seu avatar. De 2 a 32 caracteres."
        />
        <Field label="E-mail" name="email" type="email" autoComplete="email" maxLength={254} />
        <Field
          label="Senha"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          hint="Pelo menos 8 caracteres."
        />
      </PlaceholderForm>
      <p className="text-center text-sm text-ink-300">
        Já tem conta?{' '}
        <Link href="/login" className={textLink}>
          Entrar
        </Link>
      </p>
    </>
  );
}
