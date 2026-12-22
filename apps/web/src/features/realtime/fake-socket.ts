import type { Ack } from '@vo/shared';
import type { OfficeSocket } from '@/lib/socket';

type Listener = (...args: unknown[]) => void;

interface Sent {
  event: string;
  payload: unknown;
  ack: (response: Ack<unknown>) => void;
}

/**
 * Socket falso para os testes da sessão: guarda o que o cliente emite (com o ack pendente) e
 * deixa o teste fazer o papel do servidor (`serverConnect`, `serverEmit`, `respond`...).
 */
export class FakeSocket {
  id = 'fake-socket';
  connected = false;
  connectCalls = 0;
  disconnectCalls = 0;
  readonly sent: Sent[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();

  on(event: string, listener: Listener): this {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return this;
  }

  off(event: string, listener?: Listener): this {
    if (listener) this.listeners.get(event)?.delete(listener);
    else this.listeners.delete(event);
    return this;
  }

  removeAllListeners(): this {
    this.listeners.clear();
    return this;
  }

  emit(event: string, payload: unknown, ack: (response: Ack<unknown>) => void): this {
    this.sent.push({ event, payload, ack });
    return this;
  }

  connect(): this {
    this.connectCalls++;
    return this;
  }

  disconnect(): this {
    this.disconnectCalls++;
    const was = this.connected;
    this.connected = false;
    if (was) this.fire('disconnect', 'io client disconnect');
    return this;
  }

  // -------------------------------------------------------------- papel do servidor

  serverConnect(): void {
    this.connected = true;
    this.fire('connect');
  }

  serverDisconnect(reason: string): void {
    this.connected = false;
    this.fire('disconnect', reason);
  }

  serverEmit(event: string, payload: unknown): void {
    this.fire(event, payload);
  }

  /** Quantos `event` ainda esperam resposta. */
  pending(event: string): Sent[] {
    return this.sent.filter((item) => item.event === event);
  }

  /** Responde o `event` pendente mais antigo e o tira da fila. */
  respond(event: string, response: Ack<unknown>): Sent {
    const index = this.sent.findIndex((item) => item.event === event);
    if (index < 0) throw new Error(`nenhum "${event}" pendente`);
    const [item] = this.sent.splice(index, 1);
    item!.ack(response);
    return item!;
  }

  asSocket(): OfficeSocket {
    return this as unknown as OfficeSocket;
  }

  private fire(event: string, ...args: unknown[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}
