/** Classes compartilhadas de botões, links, campos e selos (Tailwind). */

const focus = 'outline-offset-2 focus-visible:outline-2 focus-visible:outline-lagoon-300';

export const buttonPrimary = `inline-flex items-center justify-center gap-2 rounded-lg bg-lagoon-400 px-4 py-2.5 text-sm font-semibold text-ink-950 shadow-[0_6px_24px_-10px_var(--color-lagoon-400)] transition-colors hover:bg-lagoon-300 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;

export const buttonSecondary = `inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-ink-100 ring-1 ring-ink-600 transition-colors hover:bg-ink-800 hover:text-ink-50 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;

export const buttonGhost = `inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-ink-200 transition-colors hover:bg-ink-800 hover:text-ink-50 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;

/** Botão pequeno dos painéis sobre o canvas (HUD). */
export const buttonChip = `inline-flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-ink-100 ring-1 ring-ink-600 transition-colors hover:bg-ink-700 hover:text-ink-50 disabled:cursor-not-allowed disabled:opacity-60 ${focus}`;

export const textLink = `font-medium text-lagoon-300 underline-offset-4 hover:underline ${focus} rounded-sm`;

export const inputBase =
  'block w-full rounded-lg bg-ink-950/70 px-3 py-2.5 text-ink-50 ring-1 transition-shadow outline-none placeholder:text-ink-500 focus:ring-2';
export const inputValid = 'ring-ink-600 focus:ring-lagoon-400';
export const inputInvalid = 'ring-rose-400/80 focus:ring-rose-300';

/** Painel flutuante sobre o canvas do escritório. */
export const floatingPanel =
  'pointer-events-auto rounded-xl bg-ink-900/90 shadow-lg ring-1 ring-ink-700/80 backdrop-blur-sm';
