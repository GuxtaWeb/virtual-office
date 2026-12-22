// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createDefaultOfficeMap, type OfficeSnapshot } from '@vo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFakeOfficeSession,
  FakeOfficeSessionProvider,
  type OfficeSession,
} from '@/features/realtime';
import { ApiError, apiErrorFromCode } from '@/lib/api';
import { useSession } from '@/lib/session-store';
import { ANA, createFetchRouter, noContent } from '@/lib/testing';
import { OfficeHud } from './office-hud';

afterEach(cleanup);

const MAP = createDefaultOfficeMap();

function snapshot(overrides: Partial<OfficeSnapshot> = {}): OfficeSnapshot {
  return {
    office: { id: 'demo-office', name: 'Escritório Demo' },
    mapVersion: 1,
    map: MAP,
    selfUserId: 'demo-ana',
    players: [],
    lockedZoneIds: [],
    serverTime: Date.now(),
    ...overrides,
  };
}

function session(overrides: Partial<OfficeSession> = {}): OfficeSession {
  return createFakeOfficeSession({ snapshot: snapshot(), selfUserId: 'demo-ana', ...overrides });
}

function renderHud(initial: OfficeSession) {
  const view = render(
    <FakeOfficeSessionProvider session={initial}>
      <OfficeHud />
    </FakeOfficeSessionProvider>,
  );
  return {
    ...view,
    update(next: OfficeSession) {
      view.rerender(
        <FakeOfficeSessionProvider session={next}>
          <OfficeHud />
        </FakeOfficeSessionProvider>,
      );
    },
  };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const lockButton = () => screen.queryByRole('button', { name: /Trancar|Destrancar/ });

describe('OfficeHud', () => {
  it('mostra o nome do escritório, a conexão, a zona atual e os links', () => {
    renderHud(session({ selfZoneId: 'reception' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Escritório Demo');
    expect(screen.getByRole('status').textContent).toBe('Conexão: Conectado');
    expect(screen.getByText('Recepção')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Escritórios' }).getAttribute('href')).toBe('/offices');
    expect(screen.getByRole('link', { name: 'Seu avatar' }).getAttribute('href')).toBe('/avatar');
  });

  it('numa zona OPEN não oferece a tranca', () => {
    renderHud(session({ selfZoneId: 'reception' }));
    expect(lockButton()).toBeNull();
  });

  it('fora de qualquer zona, diz que está fora das salas e não oferece a tranca', () => {
    renderHud(session({ selfZoneId: null }));
    expect(screen.getByText('Fora das salas')).toBeTruthy();
    expect(lockButton()).toBeNull();
  });

  it('numa sala privada destrancada, "Trancar sala" chama setZoneLock(zona, true)', async () => {
    const lock = deferred();
    const setZoneLock = vi.fn<OfficeSession['setZoneLock']>(() => lock.promise);
    const hud = renderHud(session({ selfZoneId: 'meeting-a', setZoneLock }));
    expect(screen.getByText('Sala Aurora')).toBeTruthy();
    expect(screen.getByText('Privada')).toBeTruthy();
    expect(screen.queryByText('Trancada')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Trancar sala' }));
    expect(setZoneLock).toHaveBeenCalledWith('meeting-a', true);
    const pending = screen.getByRole('button', { name: 'Trancando…' });
    expect(pending).toHaveProperty('disabled', true);
    fireEvent.click(pending);
    expect(setZoneLock).toHaveBeenCalledTimes(1);

    // O servidor confirma (zone:locked) e o Multiplayer atualiza lockedZoneIds.
    hud.update(
      session({ selfZoneId: 'meeting-a', setZoneLock, lockedZoneIds: new Set(['meeting-a']) }),
    );
    await act(async () => lock.resolve());
    expect(screen.getByRole('button', { name: 'Destrancar' })).toHaveProperty('disabled', false);
    expect(screen.getByText('Trancada')).toBeTruthy();
  });

  it('numa sala privada trancada, "Destrancar" chama setZoneLock(zona, false)', async () => {
    const setZoneLock = vi.fn<OfficeSession['setZoneLock']>(() => Promise.resolve());
    renderHud(
      session({ selfZoneId: 'meeting-b', lockedZoneIds: new Set(['meeting-b']), setZoneLock }),
    );
    expect(screen.getByText('Sala Boreal')).toBeTruthy();
    expect(screen.getByText('Trancada')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Destrancar' })));
    expect(setZoneLock).toHaveBeenCalledWith('meeting-b', false);
  });

  it('a tranca é a da sala atual: outra sala trancada não muda o botão', () => {
    renderHud(session({ selfZoneId: 'meeting-a', lockedZoneIds: new Set(['meeting-b']) }));
    expect(screen.getByRole('button', { name: 'Trancar sala' })).toBeTruthy();
    expect(screen.queryByText('Trancada')).toBeNull();
  });

  it('sem conexão ativa, a tranca fica desabilitada', () => {
    renderHud(session({ status: 'reconnecting', selfZoneId: 'meeting-a' }));
    expect(screen.getByRole('button', { name: 'Trancar sala' })).toHaveProperty('disabled', true);
  });

  it('erros da tranca aparecem em pt-BR, fecham no "×" e somem ao trocar de zona', async () => {
    const setZoneLock = vi
      .fn<OfficeSession['setZoneLock']>()
      .mockRejectedValueOnce(apiErrorFromCode('NOT_IN_ZONE', 'Not in zone'))
      .mockRejectedValueOnce(apiErrorFromCode('FORBIDDEN', 'Forbidden'));
    const hud = renderHud(session({ selfZoneId: 'meeting-a', setZoneLock }));

    fireEvent.click(screen.getByRole('button', { name: 'Trancar sala' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Você precisa estar dentro da sala para trancar ou destrancar.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Trancar sala' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Só as salas privadas podem ser trancadas.',
    );
    expect(screen.getByRole('button', { name: 'Trancar sala' })).toHaveProperty('disabled', false);

    hud.update(session({ selfZoneId: 'meeting-b', setZoneLock }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro sem status HTTP (rede, socket) mostra a mensagem do próprio erro', async () => {
    const setZoneLock = vi.fn<OfficeSession['setZoneLock']>(() =>
      Promise.reject(new ApiError(0, 'INTERNAL', 'Sem resposta do servidor.')),
    );
    renderHud(session({ selfZoneId: 'meeting-a', setZoneLock }));
    fireEvent.click(screen.getByRole('button', { name: 'Trancar sala' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Sem resposta do servidor.');
  });

  it.each([
    ['connecting', 'Conectando…'],
    ['joined', 'Conectado'],
    ['reconnecting', 'Reconectando…'],
    ['replaced', 'Desconectado'],
    ['error', 'Erro de conexão'],
  ] as const)('status %s aparece como "%s"', (status, label) => {
    renderHud(session({ status }));
    expect(screen.getByRole('status').textContent).toBe(`Conexão: ${label}`);
  });

  it('não repete o aviso de outra aba, que é do Multiplayer', () => {
    const { container } = renderHud(session({ status: 'replaced' }));
    expect(container.textContent).not.toContain('Você abriu este escritório em outra aba');
  });

  it('antes do primeiro snapshot, mostra só o essencial', () => {
    renderHud(createFakeOfficeSession({ status: 'connecting' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Escritório');
    expect(screen.queryByText('Fora das salas')).toBeNull();
    expect(lockButton()).toBeNull();
  });

  it('nome com marcação aparece como texto', () => {
    renderHud(session({ snapshot: snapshot({ office: { id: 'x', name: '<b>Time</b>' } }) }));
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toBe('<b>Time</b>');
    expect(heading.querySelector('b')).toBeNull();
  });

  it('aceita controles extras (voz e vídeo, Fase 3) ao lado dos links', () => {
    render(
      <FakeOfficeSessionProvider session={session()}>
        <OfficeHud>
          <button type="button">Microfone</button>
        </OfficeHud>
      </FakeOfficeSessionProvider>,
    );
    expect(screen.getByRole('button', { name: 'Microfone' })).toBeTruthy();
  });

  it('"Sair" encerra a sessão da conta', async () => {
    const fetchMock = createFetchRouter({ 'POST /auth/logout': noContent });
    vi.stubGlobal('fetch', fetchMock);
    useSession.setState({ status: 'authenticated', user: ANA, endedBy: null });
    renderHud(session());

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
    expect(useSession.getState()).toMatchObject({ status: 'anonymous', endedBy: 'logout' });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
});
