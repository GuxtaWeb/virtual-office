import type { MemberDto } from '@vo/shared';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/**
 * Quem é do escritório, presente ou não, buscado de novo a cada vez que `active` liga. `null`: ainda
 * não chegou. Uma falha não aparece: sem a lista, ficam as pessoas presentes, como sempre.
 */
export function useMembers(
  officeId: string | null,
  active: boolean,
): ReadonlyMap<string, MemberDto> | null {
  const [members, setMembers] = useState<ReadonlyMap<string, MemberDto> | null>(null);
  useEffect(() => {
    if (!officeId || !active) return;
    let stale = false;
    api<MemberDto[]>(`/offices/${officeId}/members`).then(
      (list) => {
        if (!stale) setMembers(new Map(list.map((member) => [member.userId, member])));
      },
      () => undefined,
    );
    return () => {
      stale = true;
    };
  }, [officeId, active]);
  return members;
}
