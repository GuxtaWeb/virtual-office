'use client';

import { CHAT_MAX_LENGTH } from '@vo/shared';
import { useEffect, useRef, useState } from 'react';
import { useOfficeSession } from '@/features/realtime';
import { MessageList } from './message-list';
import { targetKey, useChat, type ChatTarget } from './use-chat';
import { useMembers } from './use-members';

type Tab = 'office' | 'zone' | 'dm';

/** Painel lateral do chat: abas Geral, Sala e Privado, sobre o canvas (PROJECT §7.6). */
export function ChatPanel() {
  const officeId = useOfficeSession().snapshot?.office.id;
  // A chave descarta conversas e rascunhos quando o escritório muda.
  return <ChatDock key={officeId ?? ''} />;
}

function Badge({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span className="ml-1.5 rounded-full bg-ember-500 px-1.5 text-[0.65rem] leading-4 font-bold text-ink-950">
      {count}
    </span>
  );
}

function ChatDock() {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<Tab>('office');
  const [peer, setPeer] = useState<string | null>(null);
  const panel = useRef<HTMLElement>(null);

  const { selfZoneId } = useOfficeSession();
  // Saiu da sala com a aba dela aberta: volta para o Geral.
  if (tab === 'zone' && !selfZoneId) setTab('office');

  let target: ChatTarget | null = null;
  if (tab === 'office') target = { channel: 'OFFICE' };
  else if (tab === 'zone' && selfZoneId) target = { channel: 'ZONE', zoneId: selfZoneId };
  else if (tab === 'dm' && peer) target = { channel: 'DM', userId: peer };

  const { session, state, conversation, drafts, sendErrors, setDraft, send, load, rememberName } =
    useChat(open ? target : null);
  const { players, selfUserId, status, snapshot } = session;
  const members = useMembers(snapshot?.office.id ?? null, open && tab === 'dm');

  // O canvas cancela o foco nativo do clique: sem isto, WASD continuaria indo para o campo.
  useEffect(() => {
    const release = (event: PointerEvent) => {
      const focused = document.activeElement;
      if (!(focused instanceof HTMLInputElement) || !panel.current?.contains(focused)) return;
      if (!panel.current.contains(event.target as Node)) focused.blur();
    };
    document.addEventListener('pointerdown', release, true);
    return () => document.removeEventListener('pointerdown', release, true);
  }, []);

  const unreadOf = (key: string) => state.conversations[key]?.unread ?? 0;

  const peerIds = new Set([...players.keys(), ...(members?.keys() ?? [])]);
  for (const key of Object.keys(state.conversations)) {
    if (key.startsWith('dm:')) peerIds.add(key.slice(3));
  }
  if (selfUserId) peerIds.delete(selfUserId);
  const nameOf = (id: string) =>
    players.get(id)?.displayName ?? members?.get(id)?.displayName ?? state.names[id] ?? 'Pessoa';
  // Quem está no escritório vem primeiro.
  const people = [...peerIds].sort(
    (a, b) =>
      Number(players.has(b)) - Number(players.has(a)) ||
      nameOf(a).localeCompare(nameOf(b), 'pt-BR'),
  );

  const officeUnread = unreadOf('office');
  const zoneUnread = selfZoneId ? unreadOf(`zone:${selfZoneId}`) : 0;
  const dmUnread = people.reduce((sum, id) => sum + unreadOf(`dm:${id}`), 0);
  const zoneName = snapshot?.map.zones.find((zone) => zone.id === selfZoneId)?.name;

  if (!open) {
    const total = officeUnread + zoneUnread + dmUnread;
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={
          total ? `Abrir chat (${total} ${total === 1 ? 'não lida' : 'não lidas'})` : 'Abrir chat'
        }
        className="pointer-events-auto absolute right-3 bottom-3 rounded-full bg-ink-900/95 px-4 py-2.5 text-sm font-semibold text-ink-100 ring-1 ring-ink-700 hover:bg-ink-800"
      >
        Chat
        <Badge count={total} />
      </button>
    );
  }

  const tabs: { id: Tab; label: string; unread: number; disabled?: boolean }[] = [
    { id: 'office', label: 'Geral', unread: officeUnread },
    { id: 'zone', label: zoneName ?? 'Sala', unread: zoneUnread, disabled: !selfZoneId },
    { id: 'dm', label: 'Privado', unread: dmUnread },
  ];
  const key = target ? targetKey(target) : null;
  const joined = status === 'joined';

  return (
    <aside
      ref={panel}
      aria-label="Chat"
      // Quem divide a tela com o painel (barra de voz, reunião) reserva o espaço dele.
      data-chat-panel=""
      className="pointer-events-auto absolute right-3 bottom-3 flex h-[min(32rem,calc(100%-5rem))] w-80 max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl bg-ink-900/95 ring-1 ring-ink-700"
    >
      <div className="flex items-center gap-1 border-b border-ink-800 p-1.5">
        <div role="tablist" aria-label="Conversas" className="flex min-w-0 flex-1 gap-1">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              disabled={t.disabled}
              title={t.disabled ? 'Entre em uma sala para conversar nela' : undefined}
              onClick={() => setTab(t.id)}
              className={`flex min-w-0 items-center rounded-md px-2.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${
                tab === t.id ? 'bg-ink-700 text-ink-50' : 'text-ink-300 hover:bg-ink-800'
              }`}
            >
              <span className="truncate">{t.label}</span>
              <Badge count={t.unread} />
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="Minimizar chat"
          className="rounded-md px-2 py-1 text-ink-300 hover:bg-ink-800 hover:text-ink-50"
        >
          <span aria-hidden="true">—</span>
        </button>
      </div>

      {tab === 'dm' && !peer && (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {people.length === 0 && (
            <p className="p-1 text-xs text-ink-400">
              {members
                ? 'Só você faz parte deste escritório por enquanto.'
                : 'Ninguém mais está no escritório agora.'}
            </p>
          )}
          <ul className="flex flex-col gap-1">
            {people.map((id) => {
              const player = players.get(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      rememberName(id, nameOf(id));
                      setPeer(id);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-ink-800"
                  >
                    <span className="truncate">{nameOf(id)}</span>
                    <Badge count={unreadOf(`dm:${id}`)} />
                    <span className="ml-auto text-[0.65rem] text-ink-400">
                      {!player ? 'ausente' : player.connected ? 'online' : 'reconectando'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {tab === 'dm' && peer && (
        <div className="flex items-center gap-2 border-b border-ink-800 px-2 py-1.5">
          <button
            type="button"
            onClick={() => setPeer(null)}
            className="rounded-md px-2 py-1 text-xs text-ink-300 hover:bg-ink-800"
          >
            <span aria-hidden="true">← </span>Voltar
          </button>
          <span className="truncate text-sm font-semibold">{nameOf(peer)}</span>
        </div>
      )}
      {tab === 'dm' && peer && !players.has(peer) && members?.has(peer) && (
        <p className="border-b border-ink-800 px-3 py-1.5 text-xs text-ink-300">
          {nameOf(peer)} não está no escritório agora. A mensagem fica guardada nesta conversa.
        </p>
      )}

      {target && key && (
        <>
          <MessageList
            key={key}
            conversation={conversation}
            selfUserId={selfUserId}
            onRetry={(before) => void load(target, before)}
            onOlder={(before) => void load(target, before)}
          />
          {sendErrors[key] && (
            <p role="alert" className="px-3 pb-1 text-xs text-ember-300">
              {sendErrors[key]}
            </p>
          )}
          <div className="border-t border-ink-800 p-2">
            <input
              type="text"
              value={drafts[key] ?? ''}
              maxLength={CHAT_MAX_LENGTH}
              disabled={!joined}
              aria-label="Mensagem"
              placeholder={joined ? 'Escreva e tecle Enter' : 'Sem conexão…'}
              autoComplete="off"
              onChange={(event) => setDraft(key, event.target.value)}
              onKeyDown={(event) => {
                // As teclas digitadas aqui não são comandos do jogo.
                event.stopPropagation();
                if (event.key === 'Escape') event.currentTarget.blur();
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send(target);
                }
              }}
              className="w-full rounded-lg bg-ink-950 px-3 py-2 text-sm text-ink-50 ring-1 ring-ink-700 outline-none placeholder:text-ink-500 focus-visible:ring-lagoon-400 disabled:opacity-50"
            />
          </div>
        </>
      )}
    </aside>
  );
}
