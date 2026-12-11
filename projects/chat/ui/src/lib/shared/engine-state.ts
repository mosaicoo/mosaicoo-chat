import { computed, effect, Signal, signal } from '@angular/core';

import { ChatEngine, ChatState } from '@mosaicoo/chat/core';

/**
 * Espelha o estado do motor num signal do Angular, re-assinando quando a
 * instância do engine trocar. INTERNO da camada ui (não exportado no
 * public-api): componentes recebem o engine por @Input e leem daqui.
 *
 * Deve ser chamado em contexto de injeção (inicializador de campo).
 * `engine` é input required e não pode ser lido na construção (NG0950):
 * tudo aqui é preguiçoso (computed/effect rodam depois dos inputs).
 */
export function engineState(engine: Signal<ChatEngine>): Signal<ChatState> {
  const mirrored = signal<ChatState | null>(null);
  effect((onCleanup) => {
    const instance = engine();
    mirrored.set(instance.state);
    onCleanup(instance.subscribe((next) => mirrored.set(next)));
  });
  // até o primeiro tick do effect, lê direto do motor
  return computed(() => mirrored() ?? engine().state);
}
