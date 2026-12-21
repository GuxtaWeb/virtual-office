import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { buttonPrimary, buttonSecondary } from '@/components/ui';

export const metadata: Metadata = { title: 'Escritórios' };

/** Fase 1: lista de exemplo. Na Fase 2 vem de `GET /offices`. */
const OFFICES = [
  {
    id: 'demo',
    name: 'Escritório demo',
    role: 'Demonstração',
    details:
      'Mapa padrão · 32 × 24 tiles · recepção, área de trabalho, lounge e duas salas privadas',
  },
] as const;

export default function OfficesPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-ink-800">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4">
          <Wordmark />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">Seus escritórios</h1>
            <p className="mt-1 text-ink-300">Escolha um escritório para entrar.</p>
          </div>
          <button
            type="button"
            disabled
            title="Disponível na próxima fase"
            className={buttonSecondary}
          >
            Criar escritório
          </button>
        </div>

        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {OFFICES.map((office) => (
            <li
              key={office.id}
              className="flex flex-col rounded-xl bg-ink-900 p-5 ring-1 ring-ink-700"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-lg font-semibold">{office.name}</h2>
                <span className="rounded-full bg-ember-500/15 px-2.5 py-0.5 text-xs font-medium text-ember-300 ring-1 ring-ember-500/30">
                  {office.role}
                </span>
              </div>
              <p className="mt-2 flex-1 text-sm text-ink-300">{office.details}</p>
              <Link href={`/offices/${office.id}`} className={`${buttonPrimary} mt-5 self-start`}>
                Entrar
              </Link>
            </li>
          ))}
        </ul>

        <p className="mt-10 max-w-2xl text-sm text-ink-400">
          Esta é a Fase 1: a lista ainda é de exemplo e o escritório roda só no seu navegador, sem
          servidor.
        </p>
      </main>
    </div>
  );
}
