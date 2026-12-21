'use client';

import { createOfficeInputSchema, type ErrorCode, type OfficeDto } from '@vo/shared';
import type { FormEvent } from 'react';
import { api } from '@/lib/api';
import { FIELD_SPECS, formErrorsFromApi, validateForm } from '@/lib/validation';
import { Field } from '../field';
import { FormAlert } from '../form-alert';
import { buttonGhost, buttonPrimary } from '../ui';
import { useFormFields } from '../use-form-fields';

const FIELDS = { name: FIELD_SPECS.officeName };
const ORDER = ['name'] as const;
const INITIAL = { name: '' };

const MESSAGES: Partial<Record<ErrorCode, string>> = {
  RATE_LIMITED: 'Muitas tentativas. Espere um pouco e tente de novo.',
  VALIDATION_FAILED: 'Confira o nome do escritório.',
  INTERNAL: 'O servidor teve um problema. Tente de novo em instantes.',
};

interface CreateOfficeFormProps {
  onCreated: (office: OfficeDto) => void;
  onCancel: () => void;
}

/** `POST /offices`: quem cria vira o dono do escritório (mapa padrão). */
export function CreateOfficeForm({ onCreated, onCancel }: CreateOfficeFormProps) {
  const form = useFormFields(INITIAL, ORDER);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (form.pending) return;
    const result = validateForm(createOfficeInputSchema, form.values, FIELDS);
    if (!result.ok) {
      form.fail(result.fieldErrors);
      return;
    }
    form.start();
    let created: OfficeDto;
    try {
      created = await api<OfficeDto>('/offices', { body: result.data });
    } catch (err) {
      const { fieldErrors, formError } = formErrorsFromApi(err, FIELDS, MESSAGES);
      form.fail(fieldErrors, formError);
      return;
    }
    onCreated(created);
  }

  return (
    <form method="post" noValidate onSubmit={handleSubmit} className="space-y-4">
      {form.formError ? <FormAlert>{form.formError}</FormAlert> : null}
      <Field
        ref={form.inputRef('name')}
        // Abre por um clique em "Criar escritório": o foco vai direto para o campo.
        autoFocus
        label="Nome do escritório"
        name="name"
        autoComplete="off"
        maxLength={48}
        required
        hint="De 2 a 48 caracteres. Você será o dono, com o mapa padrão."
        value={form.values.name}
        onValueChange={(value) => form.setField('name', value)}
        error={form.fieldErrors.name}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={form.pending} className={buttonPrimary}>
          {form.pending ? 'Criando…' : 'Criar'}
        </button>
        <button type="button" onClick={onCancel} className={buttonGhost}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
