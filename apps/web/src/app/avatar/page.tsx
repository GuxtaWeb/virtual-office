import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Seu avatar' };

/**
 * STUB do Coordenador. Dono: Avatares (F2-AV-02). Editor com abas Corpo,
 * Cabelo, Camisa, Calça, Sapatos e Acessórios, preview girando e "Salvar"
 * via `PUT /me/avatar`. A lógica fica em `features/avatar-editor`.
 */
export default function AvatarPage() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-3xl place-items-center p-6 text-center">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold">Seu avatar</h1>
        <p className="text-ink-300">O editor de avatar chega na Fase 2.</p>
        <Link href="/offices" className="text-sm text-lagoon-300 hover:text-lagoon-200">
          Voltar aos escritórios
        </Link>
      </div>
    </main>
  );
}
