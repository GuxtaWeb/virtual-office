import { describe, expect, it } from 'vitest';
import { MemoryRealtimeStore } from './memory-realtime-store.js';
import { defineRealtimeStoreContract } from './realtime-store.contract.js';

describe('MemoryRealtimeStore (contrato do RealtimeStore)', () => {
  let seq = 0;
  defineRealtimeStoreContract(it, expect, () => {
    const prefix = `t${++seq}`;
    return { store: new MemoryRealtimeStore(), key: (name) => `${prefix}:${name}` };
  });
});

describe('MemoryRealtimeStore', () => {
  it('hitWindow usa o relógio injetado', async () => {
    let now = 1_000;
    const store = new MemoryRealtimeStore(() => now);
    expect(await store.hitWindow('k', 100)).toBe(1);
    now += 99;
    expect(await store.hitWindow('k', 100)).toBe(2);
    now += 1;
    expect(await store.hitWindow('k', 100)).toBe(1);
  });

  it('devolve cópias: mexer no Map do hgetall não altera o que está guardado', async () => {
    const store = new MemoryRealtimeStore();
    await store.hset('k', 'a', '1');
    const all = await store.hgetall('k');
    all.set('b', '2');
    expect(await store.hgetall('k')).toEqual(new Map([['a', '1']]));
  });
});
