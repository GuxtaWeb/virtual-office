'use client';

import { useLayoutEffect, useRef } from 'react';
import type { Conversation } from './chat-state';

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

interface MessageListProps {
  conversation: Conversation;
  selfUserId: string | null;
  onRetry(before?: string): void;
  onOlder(before: string): void;
}

/**
 * Mensagens de uma conversa. Nome e texto entram só como filhos de texto do
 * React: nada aqui interpreta HTML (nunca use `dangerouslySetInnerHTML`).
 */
export function MessageList({ conversation, selfUserId, onRetry, onOlder }: MessageListProps) {
  const { messages, history, error, hasMore } = conversation;
  const box = useRef<HTMLDivElement>(null);
  const newest = messages.at(-1)?.id;

  // Desce quando chega mensagem nova (e não quando se carregam as anteriores).
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest]);

  return (
    <div ref={box} role="log" className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm">
      {hasMore && history === 'ready' && (
        <button
          type="button"
          onClick={() => onOlder(messages[0]!.createdAt)}
          className="mb-2 w-full rounded-md py-1 text-xs text-lagoon-300 hover:bg-ink-800"
        >
          Carregar mensagens anteriores
        </button>
      )}
      {history === 'loading' && <p className="text-xs text-ink-400">Carregando…</p>}
      {history === 'error' && (
        <div role="alert" className="mb-2 text-xs text-ember-300">
          {error?.message}{' '}
          <button type="button" onClick={() => onRetry(error?.before)} className="underline">
            Tentar de novo
          </button>
        </div>
      )}
      {history === 'ready' && messages.length === 0 && (
        <p className="text-xs text-ink-400">Nenhuma mensagem ainda.</p>
      )}
      <ul className="flex flex-col gap-2">
        {messages.map((m) => (
          <li key={m.id}>
            <div className="flex items-baseline gap-2">
              <span
                className={`truncate text-xs font-semibold ${
                  m.senderId === selfUserId ? 'text-lagoon-300' : 'text-ember-300'
                }`}
              >
                {m.senderName}
              </span>
              <time dateTime={m.createdAt} className="shrink-0 text-[0.65rem] text-ink-400">
                {time.format(new Date(m.createdAt))}
              </time>
            </div>
            <p className="break-words whitespace-pre-wrap text-ink-100">{m.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
