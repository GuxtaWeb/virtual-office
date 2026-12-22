import type { OfficeDto, OfficeRole } from '@vo/shared';
import Link from 'next/link';
import { formatMemberCount, ROLE_LABELS } from '@/lib/office-labels';
import { adminPath, officePath } from '@/lib/routes';
import { buttonGhost, buttonPrimary } from '../ui';

const ROLE_STYLES: Readonly<Record<OfficeRole, string>> = {
  OWNER: 'bg-ember-500/15 text-ember-300 ring-ember-500/30',
  ADMIN: 'bg-lagoon-500/15 text-lagoon-300 ring-lagoon-500/30',
  MEMBER: 'bg-ink-800 text-ink-200 ring-ink-600',
};

/** Um escritório da lista: nome, o seu papel, quantos membros, "Entrar" e "Pessoas". */
export function OfficeCard({ office }: { office: OfficeDto }) {
  return (
    <li className="flex flex-col rounded-xl bg-ink-900 p-5 ring-1 ring-ink-700 transition-shadow hover:ring-ink-600">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 text-lg font-semibold break-words">{office.name}</h2>
        <span
          title="Seu papel neste escritório"
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${ROLE_STYLES[office.role]}`}
        >
          {ROLE_LABELS[office.role]}
        </span>
      </div>
      <p className="mt-2 flex-1 text-sm text-ink-300">{formatMemberCount(office.memberCount)}</p>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Link
          href={officePath(office.id)}
          aria-label={`Entrar em ${office.name}`}
          className={buttonPrimary}
        >
          Entrar
        </Link>
        <Link
          href={adminPath(office.id)}
          aria-label={`Pessoas de ${office.name}`}
          className={buttonGhost}
        >
          Pessoas
        </Link>
      </div>
    </li>
  );
}
