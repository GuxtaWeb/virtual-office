import {
  ACCESS_TOKEN_TTL_SEC,
  type AuthResponse,
  type LoginInput,
  type RegisterInput,
  type UserDto,
} from '@vo/shared';
import { create } from 'zustand';
import {
  api,
  expireSession,
  logoutSession,
  onSessionExpired,
  onSessionRefreshed,
  refreshSession,
  setAccessToken,
  withSessionLock,
} from './api';

/**
 * Sessão do usuário no cliente.
 *
 * - `bootstrap()` roda no carregamento e tenta renovar a sessão pelo cookie.
 * - Depois, o estado muda por login, cadastro, logout ou expiração.
 * - Com sessão, o access token é renovado sozinho 1 min antes de vencer, para o
 *   socket reconectar com um token válido quando a API fechar o transporte.
 */

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

/** Como a última sessão acabou. Decide se o login volta para a página de antes (`next`). */
export type SessionEnd = 'logout' | 'expired' | null;

export interface SessionState {
  status: SessionStatus;
  user: UserDto | null;
  endedBy: SessionEnd;
  /** Descobre se há sessão (refresh pelo cookie). Chamadas repetidas reaproveitam a primeira. */
  bootstrap(): Promise<void>;
  /** `POST /auth/login`. Rejeita com `ApiError` (`INVALID_CREDENTIALS`, `RATE_LIMITED`...). */
  login(input: LoginInput): Promise<void>;
  /** `POST /auth/register`. Rejeita com `ApiError` (`EMAIL_TAKEN`, `VALIDATION_FAILED`...). */
  register(input: RegisterInput): Promise<void>;
  /** Depois de login, cadastro ou refresh. */
  setAuth(res: AuthResponse): void;
  setUser(user: UserDto): void;
  /** Encerra a sessão na hora, aqui e nas outras abas, e avisa a API (cookie) em seguida. */
  logout(): Promise<void>;
}

/** Quanto antes de vencer o access token é renovado (EVENTS.md §12). */
export const REFRESH_MARGIN_MS = 60_000;
const RETRY_BASE_MS = 15_000;
const RETRY_MAX_MS = 60_000;

/** Espera até a próxima renovação: 1 min antes de vencer, nunca menos da metade da validade. */
export function refreshDelayMs(expiresInSec: number): number {
  const ttlSec =
    Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : ACCESS_TOKEN_TTL_SEC;
  const ttlMs = ttlSec * 1000;
  return Math.max(ttlMs - REFRESH_MARGIN_MS, ttlMs / 2);
}

/**
 * As outras abas deste navegador. O cookie é um só, então sair numa encerra todas: sem isto, elas
 * seguiriam abertas até o access token vencer. Só no navegador: no servidor, o canal do Node
 * juntaria as sessões de pessoas diferentes.
 */
const otherTabs = typeof window === 'undefined' ? null : new BroadcastChannel('vo-session');

let bootstrapping: Promise<void> | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function cancelScheduledRefresh(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

function scheduleRefresh(delayMs: number, attempt = 0): void {
  cancelScheduledRefresh();
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void runScheduledRefresh(attempt);
  }, delayMs);
}

async function runScheduledRefresh(attempt: number): Promise<void> {
  try {
    // Deu certo: o ouvinte de `onSessionRefreshed` chama `setAuth`, que agenda a próxima.
    if (!(await refreshSession())) expireSession();
  } catch {
    // Sem rede ou erro do servidor: tenta de novo, com espera crescente. Se o token
    // vencer antes, o 401 das chamadas e a reconexão do socket também renovam.
    if (useSession.getState().status === 'authenticated') {
      scheduleRefresh(Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS), attempt + 1);
    }
  }
}

export const useSession = create<SessionState>()((set, get) => ({
  status: 'loading',
  user: null,
  endedBy: null,

  bootstrap() {
    if (get().status !== 'loading') return Promise.resolve();
    bootstrapping ??= (async () => {
      try {
        const res = await refreshSession();
        // Login, logout ou expiração podem ter chegado enquanto o refresh estava no ar.
        if (get().status !== 'loading') return;
        if (res) get().setAuth(res);
        else set({ status: 'anonymous', user: null });
      } catch {
        // Sem resposta do servidor: segue como visitante.
        if (get().status === 'loading') set({ status: 'anonymous', user: null });
      }
    })().finally(() => {
      bootstrapping = null;
    });
    return bootstrapping;
  },

  async login(input) {
    // Login e cadastro trocam o cookie: passam pelo mesmo lock do refresh.
    const res = await withSessionLock(() =>
      api<AuthResponse>('/auth/login', { body: input, auth: false }),
    );
    get().setAuth(res);
  },

  async register(input) {
    const res = await withSessionLock(() =>
      api<AuthResponse>('/auth/register', { body: input, auth: false }),
    );
    get().setAuth(res);
  },

  setAuth(res) {
    setAccessToken(res.accessToken);
    set({ status: 'authenticated', user: res.user, endedBy: null });
    scheduleRefresh(refreshDelayMs(res.expiresIn));
  },

  setUser(user) {
    set({ user });
  },

  async logout() {
    endSession('logout');
    otherTabs?.postMessage('logout');
    await logoutSession();
  },
}));

/** Esquece a sessão nesta aba. Se ela já tinha acabado, vale o primeiro motivo. */
function endSession(endedBy: Exclude<SessionEnd, null>): void {
  cancelScheduledRefresh();
  setAccessToken(null);
  if (useSession.getState().status !== 'anonymous') {
    useSession.setState({ status: 'anonymous', user: null, endedBy });
  }
}

otherTabs?.addEventListener('message', ({ data }) => {
  if (data === 'logout') endSession('logout');
});

onSessionRefreshed((res) => {
  // Um refresh renova uma sessão viva (ou conclui o bootstrap); nunca reabre uma encerrada.
  if (useSession.getState().status !== 'anonymous') useSession.getState().setAuth(res);
});

onSessionExpired(() => endSession('expired'));
