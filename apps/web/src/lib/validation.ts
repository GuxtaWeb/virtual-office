import type { ErrorCode } from '@vo/shared';
import { ApiError } from './api';

/**
 * Validação dos formulários com os schemas do `@vo/shared` e mensagens em pt-BR.
 *
 * Os schemas mandam no que é válido; aqui só se escolhe o texto. As mensagens
 * saem do código da issue (`too_small`, `too_big`...), não do texto do zod, que
 * pode vir em inglês. Serve para a validação local e para os `details` do
 * `VALIDATION_FAILED` da API.
 */

/** Forma mínima de uma issue do zod, local ou vinda da API. */
export interface ValidationIssue {
  readonly path: readonly PropertyKey[];
  readonly code?: string;
  readonly message?: string;
  readonly minimum?: number | bigint;
  readonly maximum?: number | bigint;
}

/** Como falar de um campo nas mensagens. */
export interface FieldSpec {
  /** Sujeito da frase, com artigo: "A senha", "O nome". */
  subject: string;
  /** Campo vazio. */
  required: string;
  /** Formato inválido (ex.: e-mail). Padrão: "Confira <sujeito>.". */
  invalid?: string;
}

export const FIELD_SPECS = {
  email: {
    subject: 'O e-mail',
    required: 'Informe o seu e-mail.',
    invalid: 'Informe um e-mail válido, como nome@empresa.com.',
  },
  password: { subject: 'A senha', required: 'Informe a sua senha.' },
  newPassword: { subject: 'A senha', required: 'Crie uma senha.' },
  displayName: { subject: 'O nome', required: 'Informe o seu nome.' },
  officeName: { subject: 'O nome do escritório', required: 'Dê um nome ao escritório.' },
} as const satisfies Record<string, FieldSpec>;

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export function issueMessage(issue: ValidationIssue, spec: FieldSpec): string {
  const fallback = spec.invalid ?? `Confira ${lowerFirst(spec.subject)}.`;
  switch (issue.code) {
    case 'invalid_type':
      return spec.required;
    case 'too_small': {
      const min = Number(issue.minimum);
      if (!Number.isFinite(min) || min <= 1) return spec.required;
      return `${spec.subject} precisa de pelo menos ${min} caracteres.`;
    }
    case 'too_big': {
      const max = Number(issue.maximum);
      if (!Number.isFinite(max)) return fallback;
      return `${spec.subject} pode ter no máximo ${max} caracteres.`;
    }
    default:
      return fallback;
  }
}

/** Distribui as issues pelos campos conhecidos; `unmatched` diz se sobrou alguma. */
function collect<K extends string>(
  issues: readonly ValidationIssue[],
  fields: Record<K, FieldSpec>,
  initial: FieldErrors<K> = {},
): { fieldErrors: FieldErrors<K>; unmatched: boolean } {
  const fieldErrors: FieldErrors<K> = { ...initial };
  let unmatched = false;
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && Object.hasOwn(fields, key)) {
      const field = key as K;
      fieldErrors[field] ??= issueMessage(issue, fields[field]);
    } else {
      unmatched = true;
    }
  }
  return { fieldErrors, unmatched };
}

/** O pedaço de `schema.safeParse` que a validação usa (os schemas zod do `@vo/shared`). */
interface SafeParser<T> {
  safeParse(
    input: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: readonly ValidationIssue[] } };
}

export type FormValidation<T, K extends string> =
  { ok: true; data: T } | { ok: false; fieldErrors: FieldErrors<K> };

/**
 * Valida os valores do formulário com o schema. Campo vazio ganha a mensagem
 * de obrigatório; os outros problemas, a do código da issue.
 */
export function validateForm<T, K extends string>(
  schema: SafeParser<T>,
  values: Record<K, string>,
  fields: Record<K, FieldSpec>,
): FormValidation<T, K> {
  const empty: FieldErrors<K> = {};
  for (const key of Object.keys(fields) as K[]) {
    if (values[key].trim() === '') empty[key] = fields[key].required;
  }
  const parsed = schema.safeParse(values);
  if (parsed.success && Object.keys(empty).length === 0) return { ok: true, data: parsed.data };
  const issues = parsed.success ? [] : parsed.error.issues;
  return { ok: false, fieldErrors: collect(issues, fields, empty).fieldErrors };
}

function isIssue(value: unknown): value is ValidationIssue {
  return (
    typeof value === 'object' && value !== null && Array.isArray((value as { path?: unknown }).path)
  );
}

/** `details` de um `VALIDATION_FAILED` da API → erros por campo. */
export function fieldErrorsFromDetails<K extends string>(
  details: unknown,
  fields: Record<K, FieldSpec>,
): { fieldErrors: FieldErrors<K>; unmatched: boolean } {
  if (!Array.isArray(details) || !details.every(isIssue)) {
    return { fieldErrors: {}, unmatched: true };
  }
  return collect(details, fields);
}

const UNKNOWN_ERROR = 'Algo deu errado. Tente de novo em instantes.';

/**
 * Texto em pt-BR para mostrar um erro. Ordem: rede fora (status 0) → mensagem
 * própria do código → mensagem da API (pt-BR pelo contrato) → genérica.
 */
export function describeError(
  err: unknown,
  overrides: Partial<Record<ErrorCode, string>> = {},
): string {
  if (!(err instanceof ApiError)) return UNKNOWN_ERROR;
  if (err.status === 0) return err.message || UNKNOWN_ERROR;
  return overrides[err.code] ?? (err.message || UNKNOWN_ERROR);
}

/**
 * Erro de um envio → o que o formulário mostra. `VALIDATION_FAILED` com issues
 * dos campos vira erro por campo; o resto, um alerta geral.
 */
export function formErrorsFromApi<K extends string>(
  err: unknown,
  fields: Record<K, FieldSpec>,
  overrides: Partial<Record<ErrorCode, string>> = {},
): { fieldErrors: FieldErrors<K>; formError: string | null } {
  if (err instanceof ApiError && err.code === 'VALIDATION_FAILED') {
    const { fieldErrors, unmatched } = fieldErrorsFromDetails(err.details, fields);
    const matched = Object.keys(fieldErrors).length > 0;
    return { fieldErrors, formError: matched && !unmatched ? null : describeError(err, overrides) };
  }
  return { fieldErrors: {}, formError: describeError(err, overrides) };
}
