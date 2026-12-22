import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Só na imagem de produção: junta num pacote o servidor e o que ele usa (infra/production).
  ...(process.env.NEXT_OUTPUT === 'standalone' && {
    output: 'standalone' as const,
    outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  }),
  // Pacotes do monorepo publicados como fonte TypeScript (o @vo/shared já vem compilado em dist).
  transpilePackages: ['@vo/game', '@vo/avatar'],
  // O `next dev` não deve gerar nem recriar `apps/web/AGENTS.md`: as instruções
  // dos agentes ficam em `CLAUDE.md` e `.claude/agents/`.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // O `next start` guardaria em `.next` as páginas que já serviu, sem marcar de qual build são. O
    // Turborepo restaura builds por cima dessa pasta, e as páginas de um apareceriam em outro (por
    // exemplo, as do E2E, que apontam para outra API). Todas são estáticas: não perdem nada.
    isrFlushToDisk: false,
  },
};

export default nextConfig;
