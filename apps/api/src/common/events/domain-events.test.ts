import { DEFAULT_AVATAR } from '@vo/shared';
import { describe, expect, it, vi } from 'vitest';
import { DomainEvents } from './domain-events.js';

const profile = { userId: 'u1', displayName: 'Ana', avatar: DEFAULT_AVATAR };

describe('DomainEvents', () => {
  it('entrega o payload a todos os assinantes do evento', async () => {
    const events = new DomainEvents();
    const a = vi.fn();
    const b = vi.fn();
    events.on('user.profile-updated', a);
    events.on('user.profile-updated', b);
    events.on('office.map-updated', () => {
      throw new Error('não deveria ser chamado');
    });

    await events.emit('user.profile-updated', profile);

    expect(a).toHaveBeenCalledWith(profile);
    expect(b).toHaveBeenCalledWith(profile);
  });

  it('a função devolvida por on() cancela a assinatura', async () => {
    const events = new DomainEvents();
    const handler = vi.fn();
    const off = events.on('office.member-removed', handler);
    off();
    await events.emit('office.member-removed', { officeId: 'o1', userId: 'u1' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('um assinante que falha (síncrono ou assíncrono) não impede os outros nem rejeita emit()', async () => {
    const events = new DomainEvents();
    const after = vi.fn();
    events.on('office.map-updated', () => {
      throw new Error('falha síncrona');
    });
    events.on('office.map-updated', async () => {
      throw new Error('falha assíncrona');
    });
    events.on('office.map-updated', after);

    await expect(
      events.emit('office.map-updated', { officeId: 'o1', mapVersion: 2 }),
    ).resolves.toBeUndefined();
    expect(after).toHaveBeenCalledWith({ officeId: 'o1', mapVersion: 2 });
  });

  it('emit() espera os assinantes assíncronos terminarem', async () => {
    const events = new DomainEvents();
    const order: string[] = [];
    events.on('user.profile-updated', async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      order.push('assinante');
    });
    await events.emit('user.profile-updated', profile);
    order.push('depois do emit');
    expect(order).toEqual(['assinante', 'depois do emit']);
  });

  it('emit() sem assinantes não faz nada', async () => {
    await expect(
      new DomainEvents().emit('office.member-removed', { officeId: 'o1', userId: 'u1' }),
    ).resolves.toBeUndefined();
  });
});
