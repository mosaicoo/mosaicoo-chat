import { computed, effect, Signal, signal } from '@angular/core';

import { NotificationFeed, NotificationFeedState } from '@mosaicoo/chat/core';

/**
 * Espelha a central de avisos num signal do Angular, re-assinando quando a
 * instância trocar. INTERNO da camada ui (mesmo padrão do `engineState`;
 * inputs required não podem ser lidos na construção — NG0950).
 */
export function feedState(feed: Signal<NotificationFeed>): Signal<NotificationFeedState> {
  const mirrored = signal<NotificationFeedState | null>(null);
  effect((onCleanup) => {
    const instance = feed();
    mirrored.set(instance.state);
    onCleanup(instance.subscribe((next) => mirrored.set(next)));
  });
  return computed(() => mirrored() ?? feed().state);
}
