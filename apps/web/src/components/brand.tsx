import Link from 'next/link';

/** Marca do Virtual Office: um bloco isométrico com um ponto de presença. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" className={className}>
      <path d="M16 3 28 9 16 15 4 9Z" fill="var(--color-lagoon-300)" />
      <path d="M4 9 16 15v13L4 22Z" fill="var(--color-lagoon-600)" />
      <path d="M28 9 16 15v13l12-6Z" fill="var(--color-lagoon-500)" />
      <circle cx="16" cy="9" r="2.6" fill="var(--color-ember-500)" />
    </svg>
  );
}

/** Marca + nome, com link para a página inicial. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`inline-flex items-center gap-2.5 rounded-md font-semibold tracking-tight text-ink-50 outline-offset-4 focus-visible:outline-2 focus-visible:outline-lagoon-400 ${className}`}
    >
      <BrandMark className="size-8" />
      <span className="text-lg">Virtual Office</span>
    </Link>
  );
}
