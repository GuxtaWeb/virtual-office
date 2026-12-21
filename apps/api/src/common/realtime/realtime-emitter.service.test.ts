import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { RealtimeEmitter, type TypedServer } from './realtime-emitter.service.js';
import { rooms } from './rooms.js';

function fakeServer() {
  const operator = { emit: vi.fn() };
  const to = vi.fn().mockReturnValue(operator);
  return { server: { to } as unknown as TypedServer, to, operator };
}

describe('rooms', () => {
  it('nomeia as salas de escritório e de usuário', () => {
    expect(rooms.office('office_1')).toBe('office:office_1');
    expect(rooms.user('user_1')).toBe('user:user_1');
  });
});

describe('RealtimeEmitter', () => {
  it('antes do attach, falha com uma mensagem clara', () => {
    const emitter = new RealtimeEmitter();
    expect(emitter.attached).toBe(false);
    expect(() => emitter.toOffice('office_1')).toThrow(/Socket\.IO/);
  });

  it('toOffice e toUser miram a sala certa', () => {
    const { server, to, operator } = fakeServer();
    const emitter = new RealtimeEmitter();
    emitter.attach(server);

    expect(emitter.attached).toBe(true);
    expect(emitter.toOffice('office_1')).toBe(operator);
    expect(to).toHaveBeenLastCalledWith('office:office_1');
    expect(emitter.toUser('user_1')).toBe(operator);
    expect(to).toHaveBeenLastCalledWith('user:user_1');
  });

  it('toUsers mira a sala de cada usuário, sem repetir', () => {
    const { server, to } = fakeServer();
    const emitter = new RealtimeEmitter();
    emitter.attach(server);

    emitter.toUsers(new Set(['a', 'b']));
    expect(to).toHaveBeenLastCalledWith(['user:a', 'user:b']);
    emitter.toUsers(['a', 'b', 'a']);
    expect(to).toHaveBeenLastCalledWith(['user:a', 'user:b']);
  });

  it('um segundo servidor (outro path ou porta) não substitui o primeiro em silêncio', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const first = fakeServer();
    const second = fakeServer();
    const emitter = new RealtimeEmitter();

    emitter.attach(first.server);
    emitter.attach(first.server);
    expect(warn).not.toHaveBeenCalled();

    emitter.attach(second.server);
    emitter.toOffice('office_1');
    expect(first.to).toHaveBeenCalledWith('office:office_1');
    expect(second.to).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('toUsers([]) não vira broadcast para todos os sockets', () => {
    const { server, to } = fakeServer();
    const emitter = new RealtimeEmitter();
    emitter.attach(server);

    emitter.toUsers([]);

    const target: unknown = to.mock.lastCall?.[0];
    // `io.to([])` transmitiria para todo mundo; o alvo tem que ser uma sala que ninguém ocupa.
    expect(typeof target).toBe('string');
    expect(target).not.toMatch(/^(office|user):/);
  });
});
