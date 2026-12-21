export interface FieldProps {
  label: string;
  name: string;
  type?: 'text' | 'email' | 'password';
  autoComplete: string;
  minLength?: number;
  maxLength?: number;
  hint?: string;
}

/** Campo com rótulo e dica, já no estilo final. */
export function Field({
  label,
  name,
  type = 'text',
  autoComplete,
  minLength,
  maxLength,
  hint,
}: FieldProps) {
  const id = `field-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink-100">
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        required
        autoComplete={autoComplete}
        minLength={minLength}
        maxLength={maxLength}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="block w-full rounded-lg bg-ink-950/70 px-3 py-2.5 text-ink-50 ring-1 ring-ink-600 transition-shadow outline-none placeholder:text-ink-500 focus:ring-2 focus:ring-lagoon-400"
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-ink-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
