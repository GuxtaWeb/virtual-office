import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { SessionGate } from '@/components/session-gate';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Virtual Office', template: '%s · Virtual Office' },
  description: 'Escritório virtual em pixel art com voz por proximidade, salas privadas e chat.',
  applicationName: 'Virtual Office',
};

export const viewport: Viewport = {
  themeColor: '#0b0e1a',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="min-h-dvh bg-ink-950 font-sans text-ink-50 antialiased">
        {/* Rotas protegidas (escritórios, avatar, admin) exigem sessão: ver lib/routes.ts. */}
        <SessionGate>{children}</SessionGate>
      </body>
    </html>
  );
}
