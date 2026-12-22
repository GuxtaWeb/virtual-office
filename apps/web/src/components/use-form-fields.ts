'use client';

import { useCallback, useRef, useState } from 'react';
import type { FieldErrors } from '@/lib/validation';

/**
 * Estado de um formulário controlado: valores, erros por campo, erro geral e
 * envio em andamento. Ao mostrar erros de campo, põe o foco no primeiro.
 */
export function useFormFields<K extends string>(initial: Record<K, string>, order: readonly K[]) {
  const [values, setValues] = useState(initial);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors<K>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const inputs = useRef<Partial<Record<K, HTMLInputElement | null>>>({});

  /** Troca um valor e limpa o erro daquele campo e o erro geral. */
  const setField = useCallback((key: K, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) =>
      current[key] === undefined ? current : { ...current, [key]: undefined },
    );
    setFormError(null);
  }, []);

  /** `ref` do input de um campo (para o foco no primeiro erro). */
  const inputRef = useCallback(
    (key: K) => (element: HTMLInputElement | null) => {
      inputs.current[key] = element;
    },
    [],
  );

  /** Mostra os erros (para o envio) e foca o primeiro campo com erro. */
  const fail = useCallback(
    (errors: FieldErrors<K>, generalError: string | null = null) => {
      setPending(false);
      setFieldErrors(errors);
      setFormError(generalError);
      const first = order.find((key) => errors[key] !== undefined);
      if (first !== undefined) inputs.current[first]?.focus();
    },
    [order],
  );

  /** Começa um envio: limpa os erros e marca como pendente. */
  const start = useCallback(() => {
    setPending(true);
    setFieldErrors({});
    setFormError(null);
  }, []);

  const reset = useCallback(() => {
    setValues(initial);
    setFieldErrors({});
    setFormError(null);
    setPending(false);
  }, [initial]);

  return { values, fieldErrors, formError, pending, setField, inputRef, fail, start, reset };
}
