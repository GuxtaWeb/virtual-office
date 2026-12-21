import { describe, expect, it } from 'vitest';
import { KeyedMutex } from './keyed-mutex.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => (resolve = res));
  return { promise, resolve };
}

describe('KeyedMutex', () => {
  it('roda as tarefas da mesma chave uma de cada vez, na ordem de chegada', async () => {
    const mutex = new KeyedMutex();
    const log: string[] = [];
    const gate = deferred();

    const a = mutex.run('k', async () => {
      log.push('a:início');
      await gate.promise;
      log.push('a:fim');
      return 'a';
    });
    const b = mutex.run('k', () => {
      log.push('b');
      return 'b';
    });

    await tick();
    expect(log).toEqual(['a:início']);
    gate.resolve();
    await expect(Promise.all([a, b])).resolves.toEqual(['a', 'b']);
    expect(log).toEqual(['a:início', 'a:fim', 'b']);
  });

  it('chaves diferentes não esperam uma pela outra', async () => {
    const mutex = new KeyedMutex();
    const gate = deferred();
    const slow = mutex.run('x', () => gate.promise);
    await expect(mutex.run('y', () => 'livre')).resolves.toBe('livre');
    gate.resolve();
    await slow;
  });

  it('um erro rejeita só a própria tarefa e não trava a fila', async () => {
    const mutex = new KeyedMutex();
    const failing = mutex.run('k', async () => {
      throw new Error('falhou');
    });
    const next = mutex.run('k', () => 'depois');
    await expect(failing).rejects.toThrow('falhou');
    await expect(next).resolves.toBe('depois');
  });

  it('esquece a chave quando a fila esvazia', async () => {
    const mutex = new KeyedMutex();
    await mutex.run('k', () => undefined);
    expect(mutex.size).toBe(0);
  });
});
