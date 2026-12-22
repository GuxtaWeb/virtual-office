import { useId, type InputHTMLAttributes, type Ref } from 'react';
import { inputBase, inputInvalid, inputValid } from './ui';

type NativeInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'id' | 'type' | 'value' | 'onChange' | 'className' | 'aria-invalid' | 'aria-describedby'
>;

export interface FieldProps extends NativeInputProps {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'password';
  value: string;
  onValueChange: (value: string) => void;
  /** Erro do campo (já em pt-BR); marca o campo como inválido. */
  error?: string | undefined;
  hint?: string;
  ref?: Ref<HTMLInputElement>;
}

/** Campo controlado com rótulo, dica e erro ligados por `aria-describedby`. */
export function Field({
  label,
  type = 'text',
  value,
  onValueChange,
  error,
  hint,
  ref,
  ...input
}: FieldProps) {
  const id = useId();
  const errorId = error ? `${id}-erro` : undefined;
  const hintId = hint ? `${id}-dica` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink-100">
        {label}
      </label>
      <input
        {...input}
        ref={ref}
        id={id}
        type={type}
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${inputBase} ${error ? inputInvalid : inputValid}`}
      />
      {error ? (
        <p id={errorId} className="text-sm text-rose-300">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-xs text-ink-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
