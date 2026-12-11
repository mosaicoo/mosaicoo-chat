import { CancelableEvent } from '../model/types';

type Handler = (payload: never) => void;

/** Emitter minimalista e tipado — o core não depende de RxJS de propósito
 * (zero dependências; consumidores não-Angular não pagam nada). */
export class Emitter<Events extends Record<string, unknown>> {
  private handlers = new Map<keyof Events, Set<Handler>>();

  on<K extends keyof Events>(
    event: K,
    handler: (payload: Events[K]) => void,
  ): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as Handler);
    return () => set.delete(handler as Handler);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.handlers.get(event);
    if (!set) return;
    // cópia: um handler pode (des)inscrever outros durante a emissão
    for (const handler of [...set]) {
      (handler as (p: Events[K]) => void)(payload);
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Cria o objeto de evento cancelável dos before:*. */
export function cancelable<T>(data: T): CancelableEvent<T> {
  let canceled = false;
  let reason: string | undefined;
  return {
    data,
    get canceled() {
      return canceled;
    },
    get reason() {
      return reason;
    },
    cancel(r?: string) {
      canceled = true;
      reason = r ?? reason;
    },
  };
}
