import type { OfficeRole } from '@vo/shared';

/** Papel no escritório, como aparece na interface. */
export const ROLE_LABELS: Readonly<Record<OfficeRole, string>> = {
  OWNER: 'Dono',
  ADMIN: 'Administrador',
  MEMBER: 'Membro',
};

/** "1 membro", "12 membros". */
export function formatMemberCount(count: number): string {
  return count === 1 ? '1 membro' : `${count} membros`;
}
