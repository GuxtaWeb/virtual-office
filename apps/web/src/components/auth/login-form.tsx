'use client';

import { loginInputSchema, type ErrorCode } from '@vo/shared';
import type { FormEvent } from 'react';
import { safeNextPath } from '@/lib/routes';
import { useSession } from '@/lib/session-store';
import { FIELD_SPECS, formErrorsFromApi, validateForm } from '@/lib/validation';
import { Field } from '../field';
import { FormAlert, FormNotice } from '../form-alert';
import { buttonPrimary } from '../ui';
import { useFormFields } from '../use-form-fields';
import { useAuthRedirect } from './use-auth-redirect';

const FIELDS = { email: FIELD_SPECS.email, password: FIELD_SPECS.password };
const ORDER = ['email', 'password'] as const;
const INITIAL = { email: '', password: '' };

/** Mensagens dos erros de login (a API não diz se o e-mail existe). */
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
  RATE_LIMITED: 'Muitas tentativas de entrar. Espere um minuto e tente de novo.',
  VALIDATION_FAILED: 'Confira o e-mail e a senha.',
};

const END_NOTICES = {
  expired: 'Sua sessão expirou. Entre de novo para continuar.',
  logout: 'Você saiu da sua conta.',
} as const;

export function LoginForm({ next }: { next?: string | undefined }) {
  const target = safeNextPath(next);
  const status = useAuthRedirect(target);
  const endedBy = useSession((s) => s.endedBy);
  const login = useSession((s) => s.login);
  const form = useFormFields(INITIAL, ORDER);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.pending) return;
    const result = validateForm(loginInputSchema, form.values, FIELDS);
    if (!result.ok) {
      form.fail(result.fieldErrors);
      return;
    }
    form.start();
    try {
      // Com a sessão criada, o `useAuthRedirect` leva ao destino.
      await login(result.data);
    } catch (err) {
      const { fieldErrors, formError } = formErrorsFromApi(err, FIELDS, MESSAGES);
      form.fail(fieldErrors, formError);
    }
  }

  if (status === 'authenticated') {
    return (
      <p role="status" className="py-6 text-center text-sm text-ink-300">
        Entrando…
      </p>
    );
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="space-y-5">
      {endedBy && !form.formError ? <FormNotice>{END_NOTICES[endedBy]}</FormNotice> : null}
      {form.formError ? <FormAlert>{form.formError}</FormAlert> : null}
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
        autoComplete="current-password"
        maxLength={128}
        required
        value={form.values.password}
        onValueChange={(value) => form.setField('password', value)}
        error={form.fieldErrors.password}
      />
      <button type="submit" disabled={form.pending} className={`${buttonPrimary} w-full`}>
        {form.pending ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
