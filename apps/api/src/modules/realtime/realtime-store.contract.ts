import type { ExpectStatic, TestAPI } from 'vitest';
import type { RealtimeStore } from './realtime-store.js';

export interface StoreUnderTest {
  store: RealtimeStore;
  /** Prefixo único das chaves deste caso (o Redis dos testes é compartilhado entre arquivos). */
  key(name: string): string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Casos que toda implementação de `RealtimeStore` cumpre: a de memória (testes unitários) e a do
 * Redis (integração). Recebe `it` e `expect` para não importar o Vitest em tempo de execução.
 */
export function defineRealtimeStoreContract(
  it: TestAPI,
  expect: ExpectStatic,
  setup: () => StoreUnderTest,
): void {
  it('hget de campo ausente devolve null; hset grava e hget lê de volta', async () => {
    const { store, key } = setup();
    const k = key('hash');
    expect(await store.hget(k, 'a')).toBeNull();
    await store.hset(k, 'a', '1');
    await store.hset(k, 'b', '2');
    expect(await store.hget(k, 'a')).toBe('1');
    await store.hset(k, 'a', '3');
    expect(await store.hget(k, 'a')).toBe('3');
  });

  it('hgetall devolve todos os campos, e um Map vazio para chave inexistente', async () => {
    const { store, key } = setup();
    const k = key('hash');
    expect(await store.hgetall(k)).toEqual(new Map());
    await store.hset(k, 'a', '1');
    await store.hset(k, 'b', '2');
    expect(await store.hgetall(k)).toEqual(
      new Map([
        ['a', '1'],
        ['b', '2'],
      ]),
    );
  });

  it('hdel diz se o campo existia', async () => {
    const { store, key } = setup();
    const k = key('hash');
    await store.hset(k, 'a', '1');
    expect(await store.hdel(k, 'a')).toBe(true);
    expect(await store.hdel(k, 'a')).toBe(false);
    expect(await store.hget(k, 'a')).toBeNull();
  });

  it('guarda o texto exatamente como veio (acentos, aspas, quebras de linha)', async () => {
    const { store, key } = setup();
    const k = key('hash');
    const value = JSON.stringify({
      nome: 'Ana "Chefe" Ção',
      texto: 'linha 1\nlinha 2',
      emoji: '🙂',
    });
    await store.hset(k, 'json', value);
    expect(await store.hget(k, 'json')).toBe(value);
    expect(await store.hcas(k, 'json', value, `${value}!`)).toBe('ok');
    expect(await store.hget(k, 'json')).toBe(`${value}!`);
  });

  it('hcas cria o campo só se ele não existir', async () => {
    const { store, key } = setup();
    const k = key('hash');
    expect(await store.hcas(k, 'a', null, 'v1')).toBe('ok');
    expect(await store.hget(k, 'a')).toBe('v1');
    expect(await store.hcas(k, 'a', null, 'v2')).toBe('conflict');
    expect(await store.hget(k, 'a')).toBe('v1');
  });

  it('hcas troca o valor só se o atual for o esperado', async () => {
    const { store, key } = setup();
    const k = key('hash');
    await store.hset(k, 'a', 'v1');
    expect(await store.hcas(k, 'a', 'outro', 'v2')).toBe('conflict');
    expect(await store.hcas(k, 'b', 'v1', 'v2')).toBe('conflict');
    expect(await store.hget(k, 'b')).toBeNull();
    expect(await store.hcas(k, 'a', 'v1', 'v2')).toBe('ok');
    expect(await store.hget(k, 'a')).toBe('v2');
  });

  it('hcas com next null apaga o campo, se o valor atual for o esperado', async () => {
    const { store, key } = setup();
    const k = key('hash');
    await store.hset(k, 'a', 'v1');
    expect(await store.hcas(k, 'a', 'v0', null)).toBe('conflict');
    expect(await store.hget(k, 'a')).toBe('v1');
    expect(await store.hcas(k, 'a', 'v1', null)).toBe('ok');
    expect(await store.hget(k, 'a')).toBeNull();
    expect(await store.hgetall(k)).toEqual(new Map());
  });

  it('hcas com maxFields recusa criar campo novo num hash cheio, mas deixa atualizar', async () => {
    const { store, key } = setup();
    const k = key('hash');
    expect(await store.hcas(k, 'a', null, '1', 2)).toBe('ok');
    expect(await store.hcas(k, 'b', null, '1', 2)).toBe('ok');
    expect(await store.hcas(k, 'c', null, '1', 2)).toBe('full');
    expect(await store.hget(k, 'c')).toBeNull();
    expect(await store.hcas(k, 'a', '1', '2', 2)).toBe('ok');
    expect(await store.hcas(k, 'a', '2', null, 2)).toBe('ok');
    expect(await store.hcas(k, 'c', null, '1', 2)).toBe('ok');
  });

  it('hitWindow conta as ações da janela e recomeça quando ela termina', async () => {
    const { store, key } = setup();
    const k = key('rate');
    expect(await store.hitWindow(k, 300)).toBe(1);
    expect(await store.hitWindow(k, 300)).toBe(2);
    expect(await store.hitWindow(k, 300)).toBe(3);
    expect(await store.hitWindow(key('outra'), 300)).toBe(1);
    await sleep(450);
    expect(await store.hitWindow(k, 300)).toBe(1);
  });
}
