import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';

import { ChatNotification, NotificationFeed } from '@mosaicoo/chat/core';

import { feedState } from '../shared/feed-state';
import { MCH_LABELS } from '../shared/labels';
import { MchIcon } from '../shared/mch-icon';
import { MosChatNotificationList } from './mos-chat-notification-list';

/**
 * Sino pronto (botão + contador + popover com a lista) — atalho para hosts
 * que NÃO têm um botão próprio de topbar.
 *
 * Quem já tem o botão deve usar só o
 * `mos-chat-notification-list` dentro do próprio overlay e ler a contagem
 * de `feed.state.count` — ver docs/integration-guide.md.
 */
@Component({
  selector: 'mos-chat-notification-bell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon, MosChatNotificationList],
  host: { '(keydown.escape)': 'opened.set(false)' },
  template: `
    <button
      type="button"
      class="mch-bell"
      [attr.aria-label]="label() ?? labels.chatNotifications"
      [attr.aria-expanded]="opened()"
      (click)="opened.set(!opened())"
    >
      <mch-icon name="bell" [size]="18" />
      @if (state().count) {
        <span class="mch-bell-badge">{{ state().count }}</span>
      }
    </button>
    @if (opened()) {
      <!-- Pointer shortcut; Escape closes the popover for keyboard users. -->
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
      <div class="mch-bell-backdrop" (click)="opened.set(false)"></div>
      <div class="mch-bell-popover">
        <mos-chat-notification-list
          [feed]="feed()"
          [locale]="locale()"
          (open)="pick($event)"
        />
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-flex;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
    }

    .mch-bell {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 38px;
      height: 38px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      cursor: pointer;
    }

    .mch-bell:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-bell-badge {
      position: absolute;
      inset-block-start: -6px;
      inset-inline-end: -6px;
      min-width: 18px;
      padding: 1px 5px;
      border-radius: 999px;
      background: var(--mch-unread-bg, var(--brand-primary, #5e35b1));
      color: var(--mch-unread-fg, #fff);
      font-size: 0.65rem;
      font-weight: 700;
      text-align: center;
    }

    .mch-bell-backdrop {
      position: fixed;
      inset: 0;
      z-index: 5;
    }

    .mch-bell-popover {
      position: absolute;
      inset-block-start: calc(100% + 6px);
      inset-inline-end: 0;
      z-index: 6;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
      overflow: hidden;
    }
  `,
})
export class MosChatNotificationBell {
  protected readonly labels = inject(MCH_LABELS);

  readonly feed = input.required<NotificationFeed>();
  /** Sem valor, usa o texto do idioma corrente (MCH_LABELS). */
  readonly label = input<string | null>(null);
  readonly locale = input('pt-BR');

  /** Aviso escolhido — o host abre o chat na conversa. */
  readonly open = output<ChatNotification>();

  protected readonly opened = signal(false);
  protected readonly state = feedState(this.feed);

  protected pick(item: ChatNotification): void {
    this.opened.set(false);
    this.open.emit(item);
  }
}
