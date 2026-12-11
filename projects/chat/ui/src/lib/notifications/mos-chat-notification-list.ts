import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';

import { ChatNotification, NotificationFeed } from '@mosaicoo/chat/core';

import { formatMessageTime, initials } from '../message/format';
import { feedState } from '../shared/feed-state';
import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';

/**
 * Lista de avisos pendentes — a "caixa" que o HOST coloca no popover do
 * seu próprio botão de topbar ou dentro do
 * `mos-chat-notification-bell` (docs/integration-guide.md).
 *
 * Clicar num aviso dispensa o item e emite `(open)`; o host então abre o
 * chat na conversa (e, se quiser, destaca a mensagem pelo `id`).
 */
@Component({
  selector: 'mos-chat-notification-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  template: `
    <div class="mch-notif-head">
      <span class="mch-notif-title">{{ title() ?? labels.notificationsTitle }}</span>
      @if (state().count) {
        <button type="button" class="mch-notif-clear" (click)="clearAll()">
          <mch-icon name="check" [size]="13" /> {{ labels.markAllRead }}
        </button>
      }
    </div>
    <ul class="mch-notif-items">
      @for (item of state().items; track item.id) {
        <li>
          <button type="button" class="mch-notif-item" (click)="pick(item)">
            <span class="mch-notif-avatar" aria-hidden="true">{{ initialsOf(item) }}</span>
            <span class="mch-notif-body">
              <span class="mch-notif-top">
                <span class="mch-notif-conversation">
                  @if (item.kind === 'mention') {
                    <span class="mch-notif-mention" [attr.aria-label]="labels.mentionedYou">&#64;</span>
                  }
                  {{ item.conversationTitle || labels.unnamedConversation }}
                </span>
                <time class="mch-notif-time" [attr.datetime]="item.createdAt">
                  {{ timeOf(item.createdAt) }}
                </time>
              </span>
              <span class="mch-notif-preview">
                <strong>{{ item.authorName || labels.unknownAuthor }}:</strong>
                @if (item.text) {
                  {{ item.text }}
                } @else if (item.hasAttachments) {
                  <mch-icon name="attach" [size]="12" /> {{ labels.attachment }}
                }
              </span>
            </span>
          </button>
        </li>
      } @empty {
        <li class="mch-notif-empty">{{ emptyLabel() ?? labels.noNotifications }}</li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-width: 260px;
      max-width: 380px;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-notif-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-block-end: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
    }

    .mch-notif-title {
      font-weight: 700;
      font-size: 0.85em;
    }

    .mch-notif-clear {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: none;
      background: transparent;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font: inherit;
      font-size: 0.75em;
      cursor: pointer;
    }

    .mch-notif-items {
      margin: 0;
      padding: 4px;
      list-style: none;
      overflow-y: auto;
      max-height: 380px;
    }

    .mch-notif-item {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
      padding: 8px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }

    .mch-notif-item:hover {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }

    .mch-notif-item:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-notif-avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 18%,
        transparent
      );
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font-size: 0.7em;
      font-weight: 700;
    }

    .mch-notif-body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }

    .mch-notif-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }

    .mch-notif-conversation {
      font-weight: 600;
      font-size: 0.85em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mch-notif-mention {
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font-weight: 700;
    }

    .mch-notif-time {
      flex: none;
      font-size: 0.7em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-notif-preview {
      font-size: 0.8em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .mch-notif-empty {
      padding: 24px 12px;
      text-align: center;
      font-size: 0.85em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }
  `,
})
export class MosChatNotificationList {
  protected readonly labels = inject(MCH_LABELS);

  /** Central de avisos criada pelo host (`createNotificationFeed`). */
  readonly feed = input.required<NotificationFeed>();
  /** Sem valor, usam os textos do idioma corrente (MCH_LABELS). */
  readonly title = input<string | null>(null);
  readonly emptyLabel = input<string | null>(null);
  readonly locale = input('pt-BR');

  /** O usuário escolheu um aviso — o host abre o chat nessa conversa. */
  readonly open = output<ChatNotification>();
  /** Todas dispensadas (o host pode sincronizar o próprio badge). */
  readonly cleared = output<void>();

  protected readonly state = feedState(this.feed);

  protected initialsOf(item: ChatNotification): string {
    return initials(item.authorName || this.labels.unknownAuthor);
  }

  protected timeOf(iso: string): string {
    return formatMessageTime(iso, this.locale());
  }

  protected pick(item: ChatNotification): void {
    this.feed().dismiss(item.id);
    this.open.emit(item);
  }

  protected clearAll(): void {
    this.feed().dismissAll();
    this.cleared.emit();
  }
}
