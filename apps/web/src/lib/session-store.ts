import type { AuthResponse, UserDto } from '@vo/shared';
import { create } from 'zustand';
import { api, onSessionExpired, refreshSession, setAccessToken } from './api';

/**
 * Sessão do usuário no cliente. `bootstrap()` roda uma vez no carregamento e
 * tenta renovar a sessão pelo cookie; depois disso o estado só muda por login,
 * cadastro, logout ou expiração.
 */

export type SessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface SessionState {
  status: SessionStatus;
  user: UserDto | null;
  /** Descobre se há sessão (refresh pelo cookie). Chamadas repetidas reaproveitam a primeira. */
  bootstrap(): Promise<void>;
  /** Depois de login, cadastro ou refresh. */
  setAuth(res: AuthResponse): void;
  setUser(user: UserDto): void;
  /** Encerra a sessão na API (cookie) e localmente, mesmo se a API falhar. */
  logout(): Promise<void>;
}

let bootstrapping: Promise<void> | null = null;

export const useSession = create<SessionState>()((set, get) => ({
  status: 'loading',
  user: null,

  bootstrap() {
    if (get().status !== 'loading') return Promise.resolve();
    bootstrapping ??= (async () => {
      try {
        const res = await refreshSession();
        if (res) get().setAuth(res);
        else set({ status: 'anonymous', user: null });
      } catch {
        // Sem resposta do servidor: segue como visitante.
        set({ status: 'anonymous', user: null });
      }
    })();
    return bootstrapping;
  },

  setAuth(res) {
    setAccessToken(res.accessToken);
    set({ status: 'authenticated', user: res.user });
  },

  setUser(user) {
    set({ user });
  },

  async logout() {
    try {
      await api<void>('/auth/logout', { method: 'POST', auth: false });
    } catch {
      // Sai localmente de qualquer jeito.
    }
    setAccessToken(null);
    set({ status: 'anonymous', user: null });
  },
}));

onSessionExpired(() => {
  useSession.setState({ status: 'anonymous', user: null });
});
