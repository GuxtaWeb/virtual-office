/**
 * Quando o access token vence (ms epoch), lido do `exp` do JWT, ou `null` se não der para ler.
 * Só para agendar a renovação antes do vencimento (docs/EVENTS.md §12, item 1): a assinatura
 * quem confere é a API.
 */
export function tokenExpiresAt(token: string | null): number | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const { exp } = JSON.parse(new TextDecoder().decode(bytes)) as { exp?: unknown };
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}
