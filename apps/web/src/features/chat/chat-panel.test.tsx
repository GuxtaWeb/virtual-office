// @vitest-environment jsdom
import {
  createDefaultOfficeMap,
  DEFAULT_AVATAR,
  type ChatMessageDto,
  type MemberDto,
  type PlayerState,
} from '@vo/shared';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeOfficeSession, FakeOfficeSessionProvider } from '@/features/realtime';
import type { OfficeSession } from '@/features/realtime';
import { ApiError } from '@/lib/api';
import type { OfficeSocket } from '@/lib/socket';
import { ChatPanel } from './index';

const api = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api,
}));

const OFFICE = 'demo-office';

function player(userId: string, displayName: string, connected = true): PlayerState {
  return { userId, displayName, connected } as PlayerState;
}

let sequence = 0;
function message(over: Partial<ChatMessageDto> = {}): ChatMessageDto {
  sequence += 1;
  return {
    id: `msg-${sequence}`,
    officeId: OFFICE,
    channel: 'OFFICE',
    zoneId: null,
    recipientId: null,
    senderId: 'demo-bruno',
    senderName: 'Bruno',
    text: `mensagem ${sequence}`,
    createdAt: new Date(Date.UTC(2026, 11, 21, 15, 0, sequence)).toISOString(),
    ...over,
  };
}

/** Sessão falsa com um barramento de `chat:message` e um socket que registra os envios. */
function harness(over: Partial<OfficeSession> = {}) {
  const handlers = new Set<(m: ChatMessageDto) => void>();
  const emit = vi.fn();
  const on = ((event: string, handler: (m: ChatMessageDto) => void) => {
    if (event !== 'chat:message') return () => {};
    handlers.add(handler);
    return () => handlers.delete(handler);
  }) as OfficeSession['on'];
  const base: OfficeSession = createFakeOfficeSession({
    snapshot: {
      office: { id: OFFICE, name: 'Escritório Demo' },
      map: createDefaultOfficeMap(),
    } as OfficeSession['snapshot'],
    selfUserId: 'demo-ana',
    players: new Map([
      ['demo-ana', player('demo-ana', 'Ana')],
      ['demo-bruno', player('demo-bruno', 'Bruno')],
    ]),
    socket: { emit } as unknown as OfficeSocket,
    on,
    ...over,
  });
  const ui = (session: OfficeSession) => (
    <FakeOfficeSessionProvider session={session}>
      <ChatPanel />
    </FakeOfficeSessionProvider>
  );
  const view = render(ui(base));
  let current = base;
  return {
    emit,
    push(m: ChatMessageDto) {
      act(() => {
        for (const handler of handlers) handler(m);
      });
    },
    update(next: Partial<OfficeSession>) {
      current = { ...current, ...next };
      view.rerender(ui(current));
    },
    /** Responde o ack do último `chat:send`. */
    async ack(response: unknown) {
      const [, , callback] = emit.mock.calls.at(-1)!;
      await act(async () => callback(response));
    },
  };
}

const log = () => screen.getByRole('log');
const tab = (name: RegExp) => screen.getByRole('tab', { name });
const input = () => screen.getByRole('textbox') as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const enter = () => fireEvent.keyDown(input(), { key: 'Enter' });

beforeEach(() => {
  sequence = 0;
  api.mockReset();
  api.mockResolvedValue([]);
});
afterEach(cleanup);

describe('ChatPanel', () => {
  it('abre no Geral, carrega o histórico por REST e mostra em ordem cronológica', async () => {
    const older = message({ text: 'primeira' });
    const newer = message({ text: 'segunda' });
    api.mockResolvedValue([newer, older]);
    harness();

    await waitFor(() => expect(within(log()).getByText('segunda')).toBeTruthy());
    expect(api).toHaveBeenCalledWith(`/offices/${OFFICE}/messages?channel=OFFICE&limit=50`);
    const texts = within(log())
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(texts[0]).toContain('primeira');
    expect(texts[1]).toContain('segunda');
  });

  it('mostra as mensagens ao vivo, sem duplicar pelo id e ignorando outro escritório', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    const live = message({ text: 'ao vivo' });
    h.push(live);
    h.push(live);
    h.push(message({ text: 'de outro escritório', officeId: 'outro' }));

    expect(within(log()).getAllByText('ao vivo')).toHaveLength(1);
    expect(screen.queryByText('de outro escritório')).toBeNull();
  });

  it('HTML aparece como texto literal, nunca interpretado', async () => {
    const attack = '<img src=x onerror="window.__xss=1"><script>alert(1)</script>';
    api.mockResolvedValue([message({ text: attack, senderName: '<b>Bruno</b>' })]);
    const h = harness();
    await waitFor(() => expect(within(log()).getByText(attack)).toBeTruthy());
    h.push(message({ text: '<iframe></iframe>' }));

    expect(within(log()).getByText('<iframe></iframe>')).toBeTruthy();
    expect(within(log()).getByText('<b>Bruno</b>')).toBeTruthy();
    expect(document.querySelector('img, script, iframe, b')).toBeNull();
  });

  it('Enter envia por chat:send, limpa o campo e mostra a mensagem do ack uma vez', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    type('  olá  ');
    enter();

    expect(h.emit).toHaveBeenCalledWith(
      'chat:send',
      { channel: 'OFFICE', text: 'olá' },
      expect.any(Function),
    );
    expect(input().value).toBe('');
    const sent = message({ senderId: 'demo-ana', senderName: 'Ana', text: 'olá' });
    await h.ack({ ok: true, data: sent });
    h.push(sent);
    expect(within(log()).getAllByText('olá')).toHaveLength(1);
  });

  it('não envia mensagem vazia', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    type('   ');
    enter();
    expect(h.emit).not.toHaveBeenCalled();
  });

  it('envio recusado mostra o motivo e devolve o texto ao campo', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    type('spam');
    enter();
    await h.ack({ ok: false, error: { code: 'RATE_LIMITED', message: 'Devagar aí.' } });

    expect(screen.getByRole('alert').textContent).toContain('Devagar aí.');
    expect(input().value).toBe('spam');
  });

  it('desabilita o envio enquanto não está no escritório', () => {
    harness({ status: 'reconnecting' });
    expect(input().disabled).toBe(true);
  });

  it('teclas digitadas no chat não chegam ao jogo (window)', async () => {
    const onKey = vi.fn();
    window.addEventListener('keydown', onKey);
    harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    fireEvent.keyDown(input(), { key: 'w' });
    window.removeEventListener('keydown', onKey);
    expect(onKey).not.toHaveBeenCalled();
  });

  it('Escape e clique fora do painel devolvem o teclado ao jogo', async () => {
    harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    input().focus();
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(document.activeElement).not.toBe(input());
    input().focus();
    fireEvent.pointerDown(input());
    expect(document.activeElement).toBe(input());
    fireEvent.pointerDown(document.body);
    expect(document.activeElement).not.toBe(input());
  });

  it('aba Sala: desabilitada fora de zona; dentro, leva o nome, o histórico e o envio ZONE', async () => {
    const h = harness();
    expect((tab(/^Sala/) as HTMLButtonElement).disabled).toBe(true);

    h.update({ selfZoneId: 'meeting-a' });
    expect(tab(/Sala Aurora/).getAttribute('aria-selected')).toBe('false');
    fireEvent.click(tab(/Sala Aurora/));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `/offices/${OFFICE}/messages?channel=ZONE&zoneId=meeting-a&limit=50`,
      ),
    );
    type('oi sala');
    enter();
    expect(h.emit).toHaveBeenCalledWith(
      'chat:send',
      { channel: 'ZONE', text: 'oi sala' },
      expect.any(Function),
    );

    // Saiu da sala: volta para o Geral.
    h.update({ selfZoneId: null });
    expect(tab(/Geral/).getAttribute('aria-selected')).toBe('true');
    expect((tab(/^Sala/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('ao voltar para uma sala, recarrega o histórico em vez de mostrar o antigo', async () => {
    const h = harness({ selfZoneId: 'meeting-a' });
    api.mockResolvedValue([message({ channel: 'ZONE', zoneId: 'meeting-a', text: 'antiga' })]);
    fireEvent.click(tab(/Sala Aurora/));
    await waitFor(() => expect(within(log()).getByText('antiga')).toBeTruthy());

    h.update({ selfZoneId: null });
    api.mockResolvedValue([]);
    h.update({ selfZoneId: 'meeting-a' });
    fireEvent.click(tab(/Sala Aurora/));
    await waitFor(() => expect(screen.getByText('Nenhuma mensagem ainda.')).toBeTruthy());
    expect(screen.queryByText('antiga')).toBeNull();
  });

  it('o rascunho é de cada conversa: o que era para o privado não vai para o Geral', async () => {
    const h = harness();
    fireEvent.click(tab(/Privado/));
    fireEvent.click(screen.getByRole('button', { name: /Bruno/ }));
    type('segredo');
    fireEvent.click(tab(/Geral/));
    expect(input().value).toBe('');
    enter();
    expect(h.emit).not.toHaveBeenCalled();
  });

  it('Privado: lista os presentes (sem mim), abre a conversa, carrega e envia DM', async () => {
    const h = harness();
    fireEvent.click(tab(/Privado/));
    expect(screen.queryByRole('button', { name: /Ana/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Bruno/ }));

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(
        `/offices/${OFFICE}/messages?channel=DM&userId=demo-bruno&limit=50`,
      ),
    );
    type('psiu');
    enter();
    expect(h.emit).toHaveBeenCalledWith(
      'chat:send',
      { channel: 'DM', toUserId: 'demo-bruno', text: 'psiu' },
      expect.any(Function),
    );
    fireEvent.click(screen.getByRole('button', { name: /Voltar/ }));
    expect(screen.getByRole('button', { name: /Bruno/ })).toBeTruthy();
  });

  it('Privado: depois dos presentes, quem é do escritório e não está', async () => {
    const member = (userId: string, displayName: string): MemberDto => ({
      userId,
      displayName,
      avatar: DEFAULT_AVATAR,
      role: 'MEMBER',
      joinedAt: '2026-12-21T12:00:00.000Z',
    });
    const members = [
      member('demo-ana', 'Ana'),
      member('demo-alice', 'Alice'),
      member('demo-bruno', 'Bruno'),
    ];
    api.mockImplementation((path: string) =>
      Promise.resolve(path === `/offices/${OFFICE}/members` ? members : []),
    );
    const h = harness();
    expect(api).not.toHaveBeenCalledWith(`/offices/${OFFICE}/members`);
    fireEvent.click(tab(/Privado/));

    await screen.findByRole('button', { name: /Alice/ });
    const people = within(screen.getByRole('list')).getAllByRole('button');
    expect(people.map((button) => button.textContent)).toEqual(['Brunoonline', 'Aliceausente']);

    fireEvent.click(people[1]!);
    expect(
      screen.getByText(
        'Alice não está no escritório agora. A mensagem fica guardada nesta conversa.',
      ),
    ).toBeTruthy();
    type('Fala comigo quando chegar?');
    enter();
    expect(h.emit.mock.calls.at(-1)![1]).toEqual({
      channel: 'DM',
      toUserId: 'demo-alice',
      text: 'Fala comigo quando chegar?',
    });
  });

  it('Privado: sem a lista de membros, mostra quem está presente', async () => {
    api.mockRejectedValue(new ApiError(500, 'INTERNAL', 'Erro no servidor.'));
    harness();
    fireEvent.click(tab(/Privado/));
    await act(async () => undefined);
    expect(screen.getByRole('button', { name: /Bruno/ })).toBeTruthy();
  });

  it('conta não lidas por aba e por pessoa, e zera ao abrir a conversa', async () => {
    const h = harness({ selfZoneId: 'meeting-a' });
    await waitFor(() => expect(api).toHaveBeenCalled());
    const dm = { channel: 'DM' as const, recipientId: 'demo-ana' };
    h.push(message(dm));
    h.push(message(dm));
    h.push(message({ channel: 'ZONE', zoneId: 'meeting-a' }));
    h.push(message({ senderId: 'demo-ana' }));

    expect(within(tab(/Privado/)).getByText('2')).toBeTruthy();
    expect(within(tab(/Sala/)).getByText('1')).toBeTruthy();
    expect(within(tab(/Geral/)).queryByText('1')).toBeNull();

    fireEvent.click(tab(/Privado/));
    const bruno = screen.getByRole('button', { name: /Bruno/ });
    expect(within(bruno).getByText('2')).toBeTruthy();
    fireEvent.click(bruno);
    expect(within(tab(/Privado/)).queryByText('2')).toBeNull();
  });

  it('DM de quem já saiu continua acessível pelo nome', () => {
    const h = harness({ players: new Map([['demo-ana', player('demo-ana', 'Ana')]]) });
    h.push(message({ channel: 'DM', recipientId: 'demo-ana' }));
    fireEvent.click(tab(/Privado/));
    expect(screen.getByRole('button', { name: /Bruno/ })).toBeTruthy();
  });

  it('minimizado, deixa o canvas livre, conta as não lidas e reabre zerando o que aparece', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: /Minimizar/ }));
    expect(screen.queryByRole('tab')).toBeNull();
    h.push(message({ text: 'enquanto fechado' }));

    const open = screen.getByRole('button', { name: 'Abrir chat (1 não lida)' });
    expect(within(open).getByText('1')).toBeTruthy();
    h.push(message({ text: 'e mais uma' }));
    expect(open.getAttribute('aria-label')).toBe('Abrir chat (2 não lidas)');
    fireEvent.click(open);
    expect(within(log()).getByText('enquanto fechado')).toBeTruthy();
    expect(within(tab(/Geral/)).queryByText('1')).toBeNull();
  });

  it('depois de reconectar, busca o histórico de novo', async () => {
    const h = harness();
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    api.mockResolvedValue([message({ text: 'perdida na queda' })]);
    h.update({ status: 'reconnecting' });
    h.update({ status: 'joined' });
    await waitFor(() => expect(within(log()).getByText('perdida na queda')).toBeTruthy());
    expect(api).toHaveBeenCalledTimes(2);
  });

  it('erro no histórico aparece, com opção de tentar de novo', async () => {
    api.mockRejectedValueOnce(new ApiError(409, 'NOT_IN_ZONE', 'Você não está nesta sala.'));
    harness();
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('Você não está nesta sala.'),
    );
    api.mockResolvedValue([message({ text: 'agora foi' })]);
    fireEvent.click(screen.getByRole('button', { name: /Tentar de novo/ }));
    await waitFor(() => expect(within(log()).getByText('agora foi')).toBeTruthy());
  });

  it('carrega as anteriores sem perder nem repetir a do mesmo instante da mais antiga', async () => {
    const page = Array.from({ length: 50 }, () => message()).reverse();
    const oldest = { ...page.at(-1)!, text: 'a mais antiga da página' };
    api.mockResolvedValue([...page.slice(0, -1), oldest]);
    harness();
    await waitFor(() => expect(screen.getByRole('button', { name: /anteriores/ })).toBeTruthy());

    // A API devolve o que é anterior a `before`: 1 ms depois da mais antiga, ela vem de novo, com
    // a que foi enviada no mesmo milissegundo e ficou para a outra página.
    const twin = message({ text: 'no mesmo instante', createdAt: oldest.createdAt });
    api.mockResolvedValue([oldest, twin]);
    fireEvent.click(screen.getByRole('button', { name: /anteriores/ }));
    const before = new Date(Date.parse(oldest.createdAt) + 1).toISOString();
    await waitFor(() =>
      expect(api).toHaveBeenLastCalledWith(
        `/offices/${OFFICE}/messages?channel=OFFICE&before=${encodeURIComponent(before)}&limit=50`,
      ),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /anteriores/ })).toBeNull());
    expect(within(log()).getAllByText('no mesmo instante')).toHaveLength(1);
    expect(within(log()).getAllByText('a mais antiga da página')).toHaveLength(1);
  });
});
