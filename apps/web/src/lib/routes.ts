/**
 * Rotas da web e as regras de redirecionamento da sessão.
 *
 * - Rotas protegidas exigem sessão: sem ela, `/login?next=<rota>`.
 * - Depois do login, a pessoa volta para `next`, desde que seja um caminho
 *   interno. Qualquer outra coisa (outro site, `//host`, `javascript:`) cai no
 *   destino padrão: nunca redirecionamos para fora.
 */

/** Para onde vai quem entra sem um `next` válido. */
export const AFTER_LOGIN_PATH = '/offices';

/** Prefixos que exigem sessão. O convite (`/invites/*`) abre sem login. */
export const PROTECTED_PATH_PREFIXES = ['/offices', '/avatar', '/admin'] as const;

/** Páginas de onde não faz sentido "voltar" depois do login. */
const AUTH_PATHS = new Set(['/login', '/register']);

/** Origem fictícia só para resolver o caminho com o parser de URL do navegador. */
const PROBE_ORIGIN = 'http://vo.invalid';

/** Primeiro valor de um parâmetro de `searchParams` (que pode vir repetido). */
export function firstParam(value: string | readonly string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : value?.[0];
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Devolve `raw` normalizado se for um caminho interno; senão, `fallback`.
 * Aceita o valor cru de `searchParams` (string, lista ou nada).
 */
export function safeNextPath(
  raw: string | readonly string[] | null | undefined,
  fallback: string = AFTER_LOGIN_PATH,
): string {
  const value = typeof raw === 'string' ? raw : raw?.[0];
  // Só caminho absoluto do próprio site. Espaço, `\\host` e `javascript:` param aqui.
  if (typeof value !== 'string' || !value.startsWith('/')) return fallback;

  let url: URL;
  try {
    // O parser remove tab e quebra de linha e trata `\` como `/`: `/\t/host` vira `//host`.
    url = new URL(value, PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (url.origin !== PROBE_ORIGIN) return fallback;

  const path = `${url.pathname}${url.search}${url.hash}`;
  // `/..//host` normaliza para `//host`, que o navegador leria como outro site.
  if (path.startsWith('//') || AUTH_PATHS.has(url.pathname)) return fallback;
  return path;
}

function withNext(base: string, next: string | undefined): string {
  if (next === undefined) return base;
  const safe = safeNextPath(next);
  return safe === AFTER_LOGIN_PATH ? base : `${base}?next=${encodeURIComponent(safe)}`;
}

/** `/login`, com `next` quando o destino não é o padrão. */
export function loginPath(next?: string): string {
  return withNext('/login', next);
}

/** `/register`, com `next` quando o destino não é o padrão. */
export function registerPath(next?: string): string {
  return withNext('/register', next);
}

export function officePath(officeId: string): string {
  return `/offices/${encodeURIComponent(officeId)}`;
}

/** Pessoas, convites e nome do escritório. */
export function adminPath(officeId: string): string {
  return `/admin/${encodeURIComponent(officeId)}`;
}

/** O link que se manda para convidar alguém. */
export function invitePath(token: string): string {
  return `/invites/${encodeURIComponent(token)}`;
}
