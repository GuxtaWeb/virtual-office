/**
 * Endereços públicos do cliente. Variáveis `NEXT_PUBLIC_*` são embutidas no
 * bundle durante o build, então precisam ser lidas com acesso direto.
 * O Next só carrega `.env*` da pasta `apps/web`; os padrões batem com o `.env.example`.
 */

const trimSlash = (url: string) => url.replace(/\/+$/, '');

/** Origem da API (REST em `${API_URL}/api` e Socket.IO na raiz). */
export const API_URL = trimSlash(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000');

/** Servidor LiveKit (voz e vídeo, Fase 3). */
export const LIVEKIT_URL = trimSlash(process.env.NEXT_PUBLIC_LIVEKIT_URL || 'ws://localhost:7880');
