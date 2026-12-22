'use client';

import {
  CHAT_PAGE_SIZE,
  chatTextSchema,
  type ChatMessageDto,
  type ChatSendInput,
} from '@vo/shared';
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { useOfficeSession } from '@/features/realtime';
import { api, ApiError } from '@/lib/api';
import { emitWithAck } from '@/lib/socket';
import { chatReducer, EMPTY_CHAT, EMPTY_CONVERSATION } from './chat-state';

export type ChatTarget =
  { channel: 'OFFICE' } | { channel: 'ZONE'; zoneId: string } | { channel: 'DM'; userId: string };

export function targetKey(target: ChatTarget): string {
  if (target.channel === 'OFFICE') return 'office';
  if (target.channel === 'ZONE') return `zone:${target.zoneId}`;
  return `dm:${target.userId}`;
}

function historyPath(officeId: string, target: ChatTarget, before?: string): string {
  const query = new URLSearchParams({ channel: target.channel });
  if (target.channel === 'ZONE') query.set('zoneId', target.zoneId);
  if (target.channel === 'DM') query.set('userId', target.userId);
  // Mais 1 ms: a página pode ter cortado mensagens do mesmo instante que a mais antiga carregada.
  // As que vierem de novo saem pelo `id`.
  if (before) query.set('before', new Date(Date.parse(before) + 1).toISOString());
  query.set('limit', String(CHAT_PAGE_SIZE));
  return `/offices/${officeId}/messages?${query}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

/**
 * Liga o estado do chat à sessão: assina `chat:message`, busca o histórico da
 * conversa visível (`visible`), conta não lidas e envia por `chat:send`.
 */
export function useChat(visible: ChatTarget | null) {
  const session = useOfficeSession();
  const officeId = session.snapshot?.office.id ?? null;
  const { selfUserId, selfZoneId, status, socket, on } = session;
  const [state, dispatch] = useReducer(chatReducer, EMPTY_CHAT);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sendErrors, setSendErrors] = useState<Record<string, string>>({});
  const lastRequest = useRef(0);

  const visibleKey = visible ? targetKey(visible) : null;
  const conversation = visibleKey
    ? (state.conversations[visibleKey] ?? EMPTY_CONVERSATION)
    : EMPTY_CONVERSATION;

  useEffect(
    () =>
      on('chat:message', (message) => {
        // `user:{id}` alcança todas as abas da conta, inclusive as de outro escritório.
        if (message.officeId !== officeId) return;
        dispatch({ type: 'receive', message, selfUserId });
      }),
    [on, socket, officeId, selfUserId],
  );

  useEffect(() => {
    if (status !== 'joined') dispatch({ type: 'stale' });
  }, [status]);

  useEffect(() => {
    dispatch({ type: 'zone', zoneId: selfZoneId });
  }, [selfZoneId]);

  useLayoutEffect(() => {
    if (visibleKey && conversation.unread > 0) dispatch({ type: 'read', key: visibleKey });
  }, [visibleKey, conversation.unread]);

  const load = useCallback(
    async (target: ChatTarget, before?: string) => {
      if (!officeId) return;
      const key = targetKey(target);
      const requestId = ++lastRequest.current;
      dispatch({ type: 'loading', key, requestId });
      try {
        const messages = await api<ChatMessageDto[]>(historyPath(officeId, target, before));
        dispatch({ type: 'loaded', key, requestId, messages, before });
      } catch (error) {
        const message = errorMessage(error, 'Não foi possível carregar as mensagens.');
        dispatch({ type: 'failed', key, requestId, message, before });
      }
    },
    [officeId],
  );

  useEffect(() => {
    if (visible && status === 'joined' && conversation.history === 'idle') void load(visible);
    // `visible` é um objeto novo a cada render; a chave o identifica.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey, status, conversation.history, load]);

  const setDraft = useCallback((key: string, text: string) => {
    setDrafts((all) => ({ ...all, [key]: text }));
  }, []);

  const send = useCallback(
    async (target: ChatTarget) => {
      const key = targetKey(target);
      const draft = drafts[key] ?? '';
      const parsed = chatTextSchema.safeParse(draft);
      if (!parsed.success || !socket || status !== 'joined') return;
      const text = parsed.data;
      const payload: ChatSendInput =
        target.channel === 'DM'
          ? { channel: 'DM', toUserId: target.userId, text }
          : { channel: target.channel, text };
      setDraft(key, '');
      setSendErrors((all) => ({ ...all, [key]: '' }));
      try {
        const message = await emitWithAck(socket, 'chat:send', payload);
        dispatch({ type: 'receive', message, selfUserId });
      } catch (error) {
        const message = errorMessage(error, 'Não foi possível enviar a mensagem.');
        setSendErrors((all) => ({ ...all, [key]: message }));
        // Devolve o texto, sem pisar no que a pessoa já começou a escrever.
        setDrafts((all) => (all[key] ? all : { ...all, [key]: draft }));
      }
    },
    [drafts, socket, status, selfUserId, setDraft],
  );

  const rememberName = useCallback((userId: string, name: string) => {
    dispatch({ type: 'name', userId, name });
  }, []);

  return { session, state, conversation, drafts, sendErrors, setDraft, send, load, rememberName };
}
