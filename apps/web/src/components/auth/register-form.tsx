'use client';

import { registerInputSchema, type ErrorCode } from '@vo/shared';
import type { FormEvent } from 'react';
import { ApiError } from '@/lib/api';
import { safeNextPath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { FIELD_SPECS, formErrorsFromApi, validateForm } from '@/lib/validation';
import { Field } from '../field';
import { FormAlert } from '../form-alert';
import { buttonPrimary } from '../ui';
import { useFormFields } from '../use-form-fields';
import { useAuthRedirect } from './use-auth-redirect';

const FIELDS = {
  displayName: FIELD_SPECS.displayName,
  email: FIELD_SPECS.email,
  password: FIELD_SPECS.newPassword,
};
const ORDER = ['displayName', 'email', 'password'] as const;
const INITIAL = { displayName: '', email: '', password: '' };

const EMAIL_TAKEN = 'Este e-mail já está cadastrado.';
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  RATE_LIMITED: 'Muitas tentativas. Espere um pouco e tente de novo.',
  VALIDATION_FAILED: 'Confira os dados do cadastro.',
};

export function RegisterForm({ next }: { next?: string | undefined }) {
  const target = safeNextPath(next);
  const status = useAuthRedirect(target);
  const register = useSession((s) => s.register);
  const form = useFormFields(INITIAL, ORDER);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.pending) return;
    const result = validateForm(registerInputSchema, form.values, FIELDS);
    if (!result.ok) {
      form.fail(result.fieldErrors);
      return;
    }
    form.start();
    try {
      // A API cria a conta e o escritório pessoal; o `useAuthRedirect` leva ao destino.
      await register(result.data);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_TAKEN') {
        form.fail({ email: EMAIL_TAKEN });
        return;
      }
      const { fieldErrors, formError } = formErrorsFromApi(err, FIELDS, MESSAGES);
      form.fail(fieldErrors, formError);
    }
  }

  if (status === 'authenticated') {
    return (
      <p role="status" className="py-6 text-center text-sm text-ink-300">
        Preparando o seu escritório…
      </p>
    );
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="space-y-5">
      {form.formError ? <FormAlert>{form.formError}</FormAlert> : null}
      <Field
        ref={form.inputRef('displayName')}
        label="Nome de exibição"
        name="displayName"
        autoComplete="nickname"
        maxLength={32}
        required
        hint="Aparece sobre o seu avatar. De 2 a 32 caracteres."
        value={form.values.displayName}
        onValueChange={(value) => form.setField('displayName', value)}
        error={form.fieldErrors.displayName}
      />
      <Field
        ref={form.inputRef('email')}
        label="E-mail"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        maxLength={254}
        required
        value={form.values.email}
        onValueChange={(value) => form.setField('email', value)}
        error={form.fieldErrors.email}
      />
      <Field
        ref={form.inputRef('password')}
        label="Senha"
        name="password"
        type="password"
        autoComplete="new-password"
        maxLength={128}
        required
        hint="Pelo menos 8 caracteres."
        value={form.values.password}
        onValueChange={(value) => form.setField('password', value)}
        error={form.fieldErrors.password}
      />
      <button type="submit" disabled={form.pending} className={`${buttonPrimary} w-full`}>
        {form.pending ? 'Criando a conta…' : 'Criar conta'}
      </button>
    </form>
  );
}
