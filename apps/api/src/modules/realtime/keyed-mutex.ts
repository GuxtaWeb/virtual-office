/**
 * Fila por chave dentro do processo: as tarefas da mesma chave rodam uma de cada vez, na ordem em
 * que chegaram; chaves diferentes não se esperam. O tempo real usa uma chave por jogador e
 * escritório, para que dois `player:move` seguidos não se cruzem (o segundo parte do resultado do
 * primeiro). Entre instâncias da API, quem protege é a troca atômica do Redis (`hcas`).
 */
export class KeyedMutex {
  private readonly tails = new Map<string, Promise<void>>();

  /** Quantas chaves têm tarefas na fila (para testes e diagnóstico). */
  get size(): number {
    return this.tails.size;
  }

  run<T>(key: string, task: () => T | Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const tail = previous.then(() => new Promise<void>((resolve) => (release = resolve)));
    this.tails.set(key, tail);

    return previous.then(async () => {
      try {
        return await task();
      } finally {
        release();
        if (this.tails.get(key) === tail) this.tails.delete(key);
      }
    });
  }
}
