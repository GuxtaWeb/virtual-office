/** Classes compartilhadas de botões e links (Tailwind). */

const focus = 'outline-offset-2 focus-visible:outline-2 focus-visible:outline-lagoon-300';

export const buttonPrimary = `inline-flex items-center justify-center gap-2 rounded-lg bg-lagoon-400 px-4 py-2.5 text-sm font-semibold text-ink-950 shadow-[0_6px_24px_-10px_var(--color-lagoon-400)] transition-colors hover:bg-lagoon-300 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;

export const buttonSecondary = `inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-ink-100 ring-1 ring-ink-600 transition-colors hover:bg-ink-800 hover:text-ink-50 disabled:cursor-not-allowed disabled:opacity-50 ${focus}`;

export const buttonGhost = `inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-ink-200 transition-colors hover:bg-ink-800 hover:text-ink-50 ${focus}`;

export const textLink = `font-medium text-lagoon-300 underline-offset-4 hover:underline ${focus} rounded-sm`;
