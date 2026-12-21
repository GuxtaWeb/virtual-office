import Link from 'next/link';
import { Wordmark } from '@/components/brand';
import { IsoScene } from '@/components/iso-scene';
import { buttonGhost, buttonPrimary, buttonSecondary } from '@/components/ui';

const FEATURES = [
  {
    title: 'Voz por proximidade',
    text: 'O volume acompanha a distância entre os avatares. Chegou perto, a conversa começa.',
  },
  {
    title: 'Salas privadas',
    text: 'Entre numa sala de reunião e tranque a porta: só quem está lá dentro participa.',
  },
  {
    title: 'Chat e balões',
    text: 'Mensagens para o escritório todo, para a sala ou em privado, com balão sobre o avatar.',
  },
  {
    title: 'Seu avatar',
    text: 'Monte o visual em pixel art: pele, cabelo, roupas, sapatos e acessórios.',
  },
] as const;

export default function HomePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-6 py-5">
        <Wordmark />
        <nav aria-label="Conta" className="flex items-center gap-2">
          <Link href="/register" className={buttonGhost}>
            Criar conta
          </Link>
          <Link href="/login" className={buttonPrimary}>
            Entrar
          </Link>
        </nav>
      </header>

      <main className="flex-1">
        <section className="mx-auto grid w-full max-w-6xl items-center gap-10 px-6 pt-8 pb-16 lg:grid-cols-[1.05fr_1fr] lg:pt-16">
          <div>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full bg-ink-800/80 px-3 py-1 text-xs font-medium text-lagoon-300 ring-1 ring-ink-700">
              <span className="size-1.5 rounded-full bg-ember-500" aria-hidden="true" />
              Escritório virtual com voz por proximidade
            </p>
            <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">
              Seu time no mesmo lugar, <span className="text-lagoon-300">mesmo de longe.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-pretty text-ink-300">
              Ande até a mesa de alguém para conversar. Quem está perto ouve, quem está longe não.
              Salas privadas para as reuniões e chat para o resto.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/offices/demo" className={buttonPrimary}>
                Ver o escritório demo
              </Link>
              <Link href="/register" className={buttonSecondary}>
                Criar uma conta
              </Link>
            </div>
          </div>
          <IsoScene className="mx-auto w-full max-w-xl drop-shadow-[0_30px_40px_rgba(0,0,0,0.45)]" />
        </section>

        <section aria-labelledby="recursos" className="border-t border-ink-800 bg-ink-900/60">
          <div className="mx-auto w-full max-w-6xl px-6 py-14">
            <h2
              id="recursos"
              className="text-sm font-semibold tracking-widest text-ink-400 uppercase"
            >
              Como funciona
            </h2>
            <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-xl bg-ink-800/60 p-5 ring-1 ring-ink-700/80">
                  <h3 className="font-semibold text-ink-50">{f.title}</h3>
                  <p className="mt-2 text-sm text-ink-300">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-ink-800">
        <p className="mx-auto w-full max-w-6xl px-6 py-6 text-sm text-ink-400">
          Virtual Office · projeto em desenvolvimento (Fase 1). Arte e identidade próprias.
        </p>
      </footer>
    </div>
  );
}
