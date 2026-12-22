'use client';

import { updateOfficeInputSchema, type ErrorCode, type OfficeDto } from '@vo/shared';
import { useId, useState, type FormEvent } from 'react';
import { Field } from '@/components/field';
import { FormAlert, FormNotice } from '@/components/form-alert';
import { buttonPrimary } from '@/components/ui';
import { useFormFields } from '@/components/use-form-fields';
import { api, ApiError } from '@/lib/api';
import { FIELD_SPECS, formErrorsFromApi, validateForm } from '@/lib/validation';

const FIELDS = { name: FIELD_SPECS.officeName };
const ORDER = ['name'] as const;

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  VALIDATION_FAILED: 'Confira o nome do escritório.',
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

interface OfficePanelProps {
  officeId: string;
  name: string;
  onRenamed: (name: string) => void;
  /** A API recusou: quem está vendo deixou de ser dono ou administrador, ou saiu. */
  onAccessLost: () => void;
}

/** Renomear o escritório. Só para `OWNER` e `ADMIN`. */
export function OfficePanel({ officeId, name, onRenamed, onAccessLost }: OfficePanelProps) {
  const id = useId();
  const form = useFormFields({ name }, ORDER);
  const [saved, setSaved] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.pending) return;
    setSaved(false);
    const result = validateForm(updateOfficeInputSchema, form.values, FIELDS);
    if (!result.ok) {
      form.fail(result.fieldErrors);
      return;
    }
    form.start();
    try {
      const office = await api<OfficeDto>(`/offices/${encodeURIComponent(officeId)}`, {
        method: 'PATCH',
        body: result.data,
      });
      form.setField('name', office.name);
      form.fail({});
      setSaved(true);
      onRenamed(office.name);
    } catch (err) {
      const { fieldErrors, formError } = formErrorsFromApi(err, FIELDS, MESSAGES);
      form.fail(fieldErrors, formError);
      if (err instanceof ApiError && (err.code === 'FORBIDDEN' || err.code === 'NOT_FOUND')) {
        onAccessLost();
      }
    }
  }

  return (
    <section aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`} className="text-lg font-semibold">
        Escritório
      </h2>
      <form
        method="post"
        noValidate
        onSubmit={handleSubmit}
        className="mt-4 space-y-4 rounded-xl bg-ink-900 p-4 ring-1 ring-ink-700"
      >
        {form.formError ? <FormAlert>{form.formError}</FormAlert> : null}
        {saved ? <FormNotice>Nome salvo.</FormNotice> : null}
        <Field
          ref={form.inputRef('name')}
          label="Nome do escritório"
          name="name"
          autoComplete="off"
          maxLength={48}
          required
          hint="De 2 a 48 caracteres. Quem já está lá dentro vê o nome novo na próxima vez que abrir."
          value={form.values.name}
          onValueChange={(value) => {
            form.setField('name', value);
            setSaved(false);
          }}
          error={form.fieldErrors.name}
        />
        <button type="submit" disabled={form.pending} className={buttonPrimary}>
          {form.pending ? 'Salvando…' : 'Salvar nome'}
        </button>
      </form>
    </section>
  );
}
