import { CHAT_PAGE_SIZE, type ChatMessageDto } from '@vo/shared';

/**
 * Estado do chat de um escritório, sem React. Cada conversa tem uma chave:
 * `office`, `zone:{zoneId}` ou `dm:{userId do outro}`.
 */

export interface Conversation {
  /** Em ordem cronológica, sem repetir `id`. */
  messages: ChatMessageDto[];
  /** `idle`: o histórico precisa ser (re)buscado quando a conversa aparecer. */
  history: 'idle' | 'loading' | 'ready' | 'error';
  /** Só a resposta do pedido mais recente vale. */
  requestId: number;
  error: { message: string; before?: string } | null;
  /** Há mensagens anteriores às carregadas. */
  hasMore: boolean;
  unread: number;
}

export interface ChatState {
  conversations: Record<string, Conversation>;
  /** Nomes já vistos, para listar no Privado quem já saiu. */
  names: Record<string, string>;
}

export type ChatAction =
  | { type: 'receive'; message: ChatMessageDto; selfUserId: string | null }
  | { type: 'loading'; key: string; requestId: number }
  | {
      type: 'loaded';
      key: string;
      requestId: number;
      messages: ChatMessageDto[];
      before?: string;
    }
  | { type: 'failed'; key: string; requestId: number; message: string; before?: string }
  | { type: 'read'; key: string }
  | { type: 'name'; userId: string; name: string }
  /** A conexão caiu: mensagens podem se perder, então o histórico volta a ser buscado. */
  | { type: 'stale' }
  /** Saiu de uma sala: o que se disse lá depois não chega, então ela é esquecida. */
  | { type: 'zone'; zoneId: string | null };

export const EMPTY_CHAT: ChatState = { conversations: {}, names: {} };

export const EMPTY_CONVERSATION: Conversation = {
  messages: [],
  history: 'idle',
  requestId: 0,
  error: null,
  hasMore: false,
  unread: 0,
};

export function conversationKey(message: ChatMessageDto, selfUserId: string | null): string {
  if (message.channel === 'OFFICE') return 'office';
  if (message.channel === 'ZONE') return `zone:${message.zoneId}`;
  const peer = message.senderId === selfUserId ? message.recipientId : message.senderId;
  return `dm:${peer}`;
}

function merge(current: ChatMessageDto[], incoming: ChatMessageDto[]): ChatMessageDto[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

function update(state: ChatState, key: string, patch: Partial<Conversation>): ChatState {
  const conversation = state.conversations[key] ?? EMPTY_CONVERSATION;
  return {
    ...state,
    conversations: { ...state.conversations, [key]: { ...conversation, ...patch } },
  };
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'receive': {
      const { message, selfUserId } = action;
      const key = conversationKey(message, selfUserId);
      const conversation = state.conversations[key] ?? EMPTY_CONVERSATION;
      if (conversation.messages.some((m) => m.id === message.id)) return state;
      const own = message.senderId === selfUserId;
      const next = update(state, key, {
        messages: merge(conversation.messages, [message]),
        unread: conversation.unread + (own ? 0 : 1),
      });
      return { ...next, names: { ...next.names, [message.senderId]: message.senderName } };
    }
    case 'loading':
      return update(state, action.key, {
        history: 'loading',
        requestId: action.requestId,
        error: null,
      });
    case 'loaded': {
      const conversation = state.conversations[action.key];
      if (conversation?.requestId !== action.requestId) return state;
      const full = action.messages.length === CHAT_PAGE_SIZE;
      let current = conversation.messages;
      // Página inicial cheia: o que for mais antigo que ela pode ter um buraco no meio.
      if (full && !action.before) {
        const oldest = action.messages.at(-1)!.createdAt;
        current = current.filter((m) => m.createdAt >= oldest);
      }
      const next = update(state, action.key, {
        messages: merge(current, action.messages),
        history: 'ready',
        hasMore: full,
      });
      const names = { ...next.names };
      for (const m of action.messages) names[m.senderId] = m.senderName;
      return { ...next, names };
    }
    case 'failed':
      if (state.conversations[action.key]?.requestId !== action.requestId) return state;
      return update(state, action.key, {
        history: 'error',
        error: { message: action.message, before: action.before },
      });
    case 'read':
      return state.conversations[action.key]?.unread
        ? update(state, action.key, { unread: 0 })
        : state;
    case 'name':
      return { ...state, names: { ...state.names, [action.userId]: action.name } };
    case 'stale': {
      const entries = Object.entries(state.conversations).map(([key, c]) => [
        key,
        // `requestId: 0` descarta a resposta de um pedido ainda no ar.
        { ...c, history: 'idle' as const, requestId: 0, error: null },
      ]);
      return { ...state, conversations: Object.fromEntries(entries) };
    }
    case 'zone': {
      const entries = Object.entries(state.conversations).filter(
        ([key]) => !key.startsWith('zone:') || key === `zone:${action.zoneId}`,
      );
      return { ...state, conversations: Object.fromEntries(entries) };
    }
  }
}
