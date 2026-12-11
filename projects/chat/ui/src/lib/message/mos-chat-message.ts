import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';

import { ChatAttachment, ChatMessage, ChatParticipant } from '@mosaicoo/chat/core';

import { formatMessageTime } from './format';
import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';

/** Prévia da mensagem citada (resolvida pelo painel — o átomo não busca). */
export interface QuotedPreview {
  author?: string;
  text: string;
}

/**
 * Bolha de mensagem — átomo visual da conversa: autor (em grupos), citação,
 * texto, reações agregadas, hora, marca de edição, tombstone de apagada e
 * recibo ✓/✓✓ nas enviadas. Tema por tokens `--mch-*` com fallback para os
 * tokens do design system do host.
 */
/**
 * Estado da transcrição de UM áudio, do ponto de vista da tela.
 * `text` só existe em `ready` — pedir e falhar não é o mesmo que pedir e
 * receber vazio.
 */
export interface ChatTranscript {
  status: 'loading' | 'ready' | 'failed';
  text?: string;
}

@Component({
  selector: 'mos-chat-message',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  host: {
    '[class.mch-own]': 'own()',
    '[class.mch-deleted]': 'isDeleted()',
  },
  template: `
    <div class="mch-bubble">
      @if (showAuthor() && !own() && author(); as who) {
        <span class="mch-author">{{ who.name }}</span>
      }
      @if (quoted(); as q) {
        <span class="mch-quote">
          @if (q.author) {
            <span class="mch-quote-author">{{ q.author }}</span>
          }
          <span class="mch-quote-text">{{ q.text }}</span>
        </span>
      }
      @if (isDeleted()) {
        <span class="mch-tombstone">{{ labels.deletedMessage }}</span>
      } @else {
        @if (message().forwarded) {
          <span class="mch-forwarded"><mch-icon name="forward" [size]="11" /> {{ labels.forwarded }}</span>
        }
        @if (message().attachments; as attachments) {
          @if (attachments.length) {
            <span class="mch-attachments">
              @for (att of attachments; track att.id) {
                @if (att.kind === 'image' && att.url) {
                  <!--
                    BOTÃO, não <img> com (click): ampliar é ação, e ação
                    precisa de foco e teclado. O <img> sozinho não é
                    alcançável por Tab nem responde a Enter.
                  -->
                  <button
                    type="button"
                    class="mch-att-image-btn"
                    [attr.aria-label]="labels.openImage(att.name)"
                    (click)="attachmentOpen.emit(att)"
                  >
                    <img class="mch-att-image" [src]="att.url" [alt]="att.name" loading="lazy" />
                  </button>
                } @else if (att.kind === 'audio' && att.url) {
                  <span class="mch-att-voice">
                    <audio class="mch-att-audio" controls [src]="att.url"></audio>
                    <!--
                      TRANSCREVER é capability do host (o modelo de fala
                      mora no servidor dele). Sem ela o botão não existe —
                      a mesma regra do ✨ resumir.
                    -->
                    @if (canTranscribe()) {
                      @if (transcriptOf(att); as t) {
                        @if (t.status === 'loading') {
                          <span class="mch-transcribing">{{ labels.transcribing }}</span>
                        } @else if (t.status === 'failed') {
                          <button
                            type="button"
                            class="mch-transcribe"
                            (click)="transcribe.emit(att)"
                          >
                            <mch-icon name="retry" [size]="12" /> {{ labels.transcribeFailed }}
                          </button>
                        } @else {
                          <span class="mch-transcript">{{ t.text }}</span>
                        }
                      } @else {
                        <button type="button" class="mch-transcribe" (click)="transcribe.emit(att)">
                          <mch-icon name="sparkles" [size]="12" /> {{ labels.transcribe }}
                        </button>
                      }
                    }
                  </span>
                } @else {
                  <a
                    class="mch-att-file"
                    [attr.href]="att.url ?? null"
                    target="_blank"
                    rel="noopener"
                    ><mch-icon name="attach" [size]="13" /> {{ att.name }}</a
                  >
                }
              }
            </span>
          }
        }
        @if (message().text) {
          <span class="mch-text"
            >@for (segment of textSegments(); track $index) {@if (segment.mention) {<span
                class="mch-mention"
                >{{ segment.text }}</span
              >} @else {{{ segment.text }}}}</span
          >
        }
        @if (message().reactions; as reactions) {
          @if (reactions.length) {
            <span class="mch-reactions">
              @for (r of reactions; track r.emoji) {
                <span class="mch-reaction">{{ r.emoji }} {{ r.participantIds.length }}</span>
              }
            </span>
          }
        }
      }
      <!--
        SLOT das ações da mensagem. O átomo não conhece ação nenhuma — quem
        projeta é o painel, que tem o motor e a política. Aqui só existe o LUGAR:
        o canto da bolha.
      -->
      <ng-content />
      <span class="mch-meta">
        @if (message().editedAt && !isDeleted()) {
          <span class="mch-edited">{{ labels.edited }}</span>
        }
        <time class="mch-time" [attr.datetime]="message().createdAt">{{ time() }}</time>
        @if (own() && !isDeleted() && ticks()) {
          <span class="mch-ticks" [class.mch-read]="message().status === 'read'">{{
            ticks()
          }}</span>
        }
        @if (own() && !isDeleted() && message().status === 'failed') {
          <span class="mch-failed">⚠ {{ labels.failed }}</span>
        }
      </span>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      justify-content: flex-start;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
    }

    :host(.mch-own) {
      justify-content: flex-end;
    }

    .mch-bubble {
      position: relative; /* âncora do slot de ações */
      display: inline-flex;
      flex-direction: column;
      gap: 2px;
      max-width: var(--mch-bubble-max-width, 72%);
      padding: var(--mch-bubble-padding, 8px 12px);
      border-radius: var(--mch-radius-bubble, var(--radius-md, 14px));
      border-end-start-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: var(--mch-bubble-in-bg, var(--color-surface, #efedf3));
      color: var(--mch-bubble-in-fg, var(--color-foreground, #241f33));
      overflow-wrap: anywhere;
    }

    :host(.mch-own) .mch-bubble {
      border-end-start-radius: var(--mch-radius-bubble, var(--radius-md, 14px));
      border-end-end-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: var(--mch-bubble-out-bg, var(--brand-primary, #5e35b1));
      color: var(--mch-bubble-out-fg, #ffffff);
    }

    .mch-author {
      font-size: 0.78em;
      font-weight: 600;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-quote {
      display: flex;
      flex-direction: column;
      padding: 4px 8px;
      border-inline-start: 3px solid var(--mch-accent, var(--brand-primary, #5e35b1));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: color-mix(in srgb, currentColor 8%, transparent);
      font-size: 0.85em;
    }

    .mch-quote-author {
      font-weight: 600;
      font-size: 0.9em;
    }

    .mch-quote-text {
      opacity: 0.85;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .mch-text {
      white-space: pre-wrap;
    }

    .mch-forwarded {
      font-size: 0.75em;
      font-style: italic;
      opacity: 0.75;
    }

    .mch-mention {
      font-weight: 600;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      background: color-mix(in srgb, currentColor 12%, transparent);
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      padding-inline: 2px;
    }

    :host(.mch-own) .mch-mention {
      color: var(--mch-bubble-out-fg, #ffffff);
    }

    .mch-attachments {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .mch-att-image-btn {
      display: block;
      padding: 0;
      border: none;
      background: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      cursor: zoom-in;
      line-height: 0;
    }

    .mch-att-image-btn:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-att-image {
      max-width: 100%;
      max-height: 220px;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      object-fit: cover;
    }

    .mch-att-voice {
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }

    /* o texto da fala é conteúdo, não enfeite: legível, e destacado do
       áudio por uma barra lateral (mesma linguagem da citação) */
    .mch-transcript {
      border-inline-start: 2px solid color-mix(in srgb, currentColor 25%, transparent);
      padding-inline-start: 8px;
      font-size: 0.9em;
      opacity: 0.9;
      white-space: pre-wrap;
    }

    /* classe PRÓPRIA para o estado de espera: com o mesmo nome do texto
       pronto, "existe transcrição na tela" passava a ser verdade antes de
       existir transcrição nenhuma */
    .mch-transcribing {
      font-size: 0.85em;
      opacity: 0.6;
      font-style: italic;
    }

    .mch-transcribe {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      align-self: flex-start;
      padding: 2px 6px;
      border: none;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
      color: inherit;
      font: inherit;
      font-size: 0.78em;
      cursor: pointer;
    }

    .mch-transcribe:hover {
      background: color-mix(in srgb, currentColor 18%, transparent);
    }

    .mch-att-audio {
      max-width: 100%;
    }

    .mch-att-file {
      color: inherit;
      font-weight: 500;
      overflow-wrap: anywhere;
    }

    .mch-tombstone {
      font-style: italic;
      opacity: 0.7;
    }

    .mch-reactions {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-block-start: 2px;
    }

    .mch-reaction {
      padding: 1px 6px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
      font-size: 0.8em;
    }

    .mch-meta {
      display: inline-flex;
      gap: 6px;
      align-self: flex-end;
      align-items: baseline;
      font-size: 0.72em;
      opacity: 0.75;
    }

    .mch-ticks {
      letter-spacing: -0.12em;
    }

    /* recibo "lida": realce no acento com contraste sobre a bolha enviada */
    .mch-ticks.mch-read {
      color: var(--mch-accent-contrast, #ffffff);
      opacity: 1;
    }

    .mch-failed {
      font-weight: 600;
      color: var(--mch-danger, #b3261e);
      opacity: 1;
    }

    :host(.mch-own) .mch-failed {
      color: var(--mch-bubble-out-fg, #ffffff);
    }
  `,
})
export class MosChatMessage {
  protected readonly labels = inject(MCH_LABELS);

  /** A mensagem a exibir. */
  readonly message = input.required<ChatMessage>();
  /** Autor resolvido pelo host/lista (a bolha não conhece o roster). */
  readonly author = input<ChatParticipant | undefined>(undefined);
  /** true = mensagem do próprio usuário (alinhada à direita, com recibo). */
  readonly own = input(false);
  /** Exibe o nome do autor (útil em canais; DMs costumam ocultar). */
  readonly showAuthor = input(true);
  /** Prévia da mensagem citada (`replyToId` resolvido pelo painel). */
  readonly quoted = input<QuotedPreview | null>(null);
  /** Nomes dos mencionados (resolvidos pelo painel via `message.mentions`)
   * — ocorrências de `@Nome` no texto ganham destaque. */
  readonly mentionNames = input<readonly string[]>([]);
  /** Locale de formatação de hora; herdado do host. */
  readonly locale = input('pt-BR');

  /** Imagem clicada — quem abre o visualizador é o PAINEL (o átomo não
   * conhece overlay nem os anexos das outras mensagens). */
  readonly attachmentOpen = output<ChatAttachment>();
  /** Pedido de transcrição de um áudio — quem transcreve é o painel. */
  readonly transcribe = output<ChatAttachment>();

  /** Há capability de transcrição no host (senão o botão não existe). */
  readonly canTranscribe = input(false);
  /**
   * Transcrições por id de ANEXO (não de mensagem): uma mensagem pode
   * levar mais de um áudio, e cada um tem o seu texto e o seu estado.
   */
  readonly transcripts = input<Readonly<Record<string, ChatTranscript>>>({});

  protected transcriptOf(attachment: ChatAttachment): ChatTranscript | null {
    return this.transcripts()[attachment.id] ?? null;
  }

  protected readonly isDeleted = computed(() => !!this.message().deletedAt);
  protected readonly time = computed(() =>
    formatMessageTime(this.message().createdAt, this.locale()),
  );

  /** Texto fatiado em segmentos comuns e menções `@Nome` destacáveis. */
  protected readonly textSegments = computed(() => {
    const text = this.message().text ?? '';
    const names = this.mentionNames();
    if (!text || !names.length) return [{ text, mention: false }];
    const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const tokens = new Set(names.map((n) => `@${n}`));
    return text
      .split(new RegExp(`(${escaped.map((n) => `@${n}`).join('|')})`))
      .filter((segment) => segment !== '')
      .map((segment) => ({ text: segment, mention: tokens.has(segment) }));
  });

  /** ✓ enviada/entregue, ✓✓ lida; nada enquanto envia ou se falhou. */
  protected readonly ticks = computed(() => {
    switch (this.message().status) {
      case 'sent':
      case 'delivered':
        return '✓';
      case 'read':
        return '✓✓';
      default:
        return '';
    }
  });
}
