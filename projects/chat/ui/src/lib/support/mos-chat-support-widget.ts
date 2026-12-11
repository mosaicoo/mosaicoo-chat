import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';

import { ChatEngine } from '@mosaicoo/chat/core';

import { MosChatConversationPanel } from '../panel/mos-chat-conversation-panel';
import { engineState } from '../shared/engine-state';
import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';
import { inject } from '@angular/core';

/**
 * Widget de ATENDIMENTO — a versão do produto que roda no site de um
 * terceiro, não dentro do host.
 *
 * É só uma casca: bolha flutuante + painel de conversa, ancorados num
 * canto. Toda a lógica continua no motor e no painel — nenhuma regra nova
 * mora aqui. Quem embute é quem abre a sessão de suporte no back-end e
 * entrega `engine` + `conversationId` prontos; a lib não inventa
 * identidade de visitante nem conhece tenant.
 *
 * Não-lidas: a bolha mostra o contador da conversa enquanto o painel está
 * fechado — é o único aviso que o visitante recebe.
 */
@Component({
  selector: 'mos-chat-support-widget',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon, MosChatConversationPanel],
  template: `
    <div class="mch-widget" [class.mch-widget-left]="side() === 'left'">
      @if (open()) {
        <section class="mch-widget-panel" role="dialog" [attr.aria-label]="heading()">
          <header class="mch-widget-bar">
            <strong>{{ heading() }}</strong>
            <button
              type="button"
              class="mch-widget-close"
              [attr.aria-label]="labels.closeSupport"
              (click)="setOpen(false)"
            >
              <mch-icon name="minus" [size]="16" />
            </button>
          </header>
          <mos-chat-conversation-panel
            [engine]="engine()"
            [conversationId]="conversationId()"
            [upload]="upload()"
            (typing)="typing.emit($event)"
          />
        </section>
      }

      <button
        type="button"
        class="mch-widget-launcher"
        [attr.aria-label]="open() ? labels.closeSupport : labels.openSupport"
        [attr.aria-expanded]="open()"
        (click)="setOpen(!open())"
      >
        <mch-icon [name]="open() ? 'close' : 'send'" [size]="20" />
        @if (!open() && unread()) {
          <span class="mch-widget-badge">{{ unread() }}</span>
        }
      </button>
    </div>
  `,
  styles: `
    :host {
      position: fixed;
      inset: auto var(--mch-widget-gap, 20px) var(--mch-widget-gap, 20px) auto;
      z-index: var(--mch-widget-z, 2147483000);
      font-family: var(--mch-font, var(--mos-font-body, system-ui, sans-serif));
    }
    :host(.mch-widget-side-left) {
      inset: auto auto var(--mch-widget-gap, 20px) var(--mch-widget-gap, 20px);
    }
    .mch-widget {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 12px;
    }
    .mch-widget-left {
      align-items: flex-start;
    }
    .mch-widget-panel {
      display: flex;
      flex-direction: column;
      width: min(380px, calc(100vw - 32px));
      height: min(560px, calc(100vh - 120px));
      overflow: hidden;
      background: var(--mch-surface, var(--mos-surface, #fff));
      border: 1px solid var(--mch-border, var(--mos-outline, #e3e3e8));
      border-radius: var(--mch-radius-lg, 16px);
      box-shadow: var(--mch-shadow-lg, 0 18px 48px rgb(0 0 0 / 0.22));
    }
    .mch-widget-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      color: var(--mch-on-accent, #fff);
      background: var(--mch-accent, var(--mos-primary, #6b3fa0));
    }
    .mch-widget-close {
      display: inline-flex;
      padding: 4px;
      color: inherit;
      background: none;
      border: 0;
      border-radius: 6px;
      cursor: pointer;
    }
    .mch-widget-close:hover {
      background: rgb(255 255 255 / 0.18);
    }
    .mch-widget-panel mos-chat-conversation-panel {
      flex: 1;
      min-height: 0;
    }
    .mch-widget-launcher {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      color: var(--mch-on-accent, #fff);
      background: var(--mch-accent, var(--mos-primary, #6b3fa0));
      border: 0;
      border-radius: 50%;
      box-shadow: var(--mch-shadow-lg, 0 10px 26px rgb(0 0 0 / 0.28));
      cursor: pointer;
    }
    .mch-widget-launcher:hover {
      filter: brightness(1.08);
    }
    .mch-widget-launcher:focus-visible {
      outline: 2px solid var(--mch-accent, #6b3fa0);
      outline-offset: 3px;
    }
    .mch-widget-badge {
      position: absolute;
      top: -2px;
      right: -2px;
      min-width: 20px;
      padding: 0 5px;
      font-size: 11px;
      font-weight: 700;
      line-height: 20px;
      color: #fff;
      background: var(--mch-danger, #d33);
      border-radius: 10px;
    }
  `,
  host: { '[class.mch-widget-side-left]': "side() === 'left'" },
})
export class MosChatSupportWidget {
  readonly engine = input.required<ChatEngine>();
  readonly conversationId = input.required<string>();
  /** Título da barra. `null` = rótulo padrão do idioma corrente. */
  readonly title = input<string | null>(null);
  readonly side = input<'right' | 'left'>('right');
  /** Começa aberto (útil quando o site abre o chat por um botão próprio). */
  readonly startOpen = input(false);
  /** Capability de anexos do host (adapter) — ausente esconde 📎/🎤. */
  readonly upload = input<((file: File) => Promise<import('@mosaicoo/chat/core').ChatAttachment>) | null>(
    null,
  );

  readonly openChange = output<boolean>();
  readonly typing = output<string>();

  protected readonly labels = inject(MCH_LABELS);
  private readonly state = engineState(this.engine);
  private readonly manual = signal<boolean | null>(null);

  protected readonly open = computed(() => this.manual() ?? this.startOpen());
  protected readonly heading = computed(() => this.title() ?? this.labels.supportTitle);
  protected readonly unread = computed(
    () =>
      this.state().conversations.find((c) => c.id === this.conversationId())?.unreadCount ?? 0,
  );

  protected setOpen(open: boolean): void {
    this.manual.set(open);
    this.openChange.emit(open);
  }
}
