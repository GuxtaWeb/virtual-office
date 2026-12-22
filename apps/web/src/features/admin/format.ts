const DATE = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' });
const DATE_TIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' });

/** "22 de dez. de 2026", no fuso de quem vê. */
export function formatDate(iso: string): string {
  return DATE.format(new Date(iso));
}

/** "22 de dez. de 2026, 14:30", no fuso de quem vê. */
export function formatDateTime(iso: string): string {
  return DATE_TIME.format(new Date(iso));
}
