import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pacotes do monorepo publicados como fonte TypeScript (o @vo/shared já vem compilado em dist).
  transpilePackages: ['@vo/game', '@vo/avatar'],
  // O `next dev` não deve gerar nem recriar `apps/web/AGENTS.md`: as instruções
  // dos agentes ficam em `CLAUDE.md` e `.claude/agents/`.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
