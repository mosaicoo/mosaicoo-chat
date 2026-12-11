import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  Injector,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { ChatEngine, ChatMessage } from '@mosaicoo/chat/core';

import { formatMessageTime } from '../message/format';
import { engineState } from '../shared/engine-state';
import { MCH_LABELS } from '../shared/labels';
import { MchIcon } from '../shared/mch-icon';
import { highlightSegments, matchesSearch } from '../shared/text-match';

/** Função de busca do host — vem do adapter (`search`), capability opcional. */
export type ChatSearchFn = (
  query: string,
  options?: { conversationId?: string },
) => Promise<ChatMessage[]>;

/**
 * Busca no histórico, com duas fontes que se somam:
 *
 * 1. **local, sempre** — o que já está na memória do motor, casado de
 *    forma tolerante (partes de palavra, sem caixa, sem acento, vários
 *    termos; ver `text-match.ts`). É instantâneo e não depende do host;
 * 2. **servidor, quando existe** — a capability `search` do adapter
 *    alcança o histórico ANTIGO, que a lib não tem.
 *
 * Serve aos dois escopos: global (sem `conversationId`) e dentro de uma
 * conversa (com ele).
 */
@Component({
  selector: 'mos-chat-search',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  template: `
    <div class="mch-search-box">
      <mch-icon name="search" [size]="15" />
      <input
        #box
        type="search"
        [placeholder]="placeholder() ?? labels.searchMessagesPlaceholder"
        [attr.aria-label]="placeholder() ?? labels.searchMessagesPlaceholder"
        (input)="onInput(box.value)"
        (keydown.escape)="clear(box)"
      />
      @if (query()) {
        <button type="button" [attr.aria-label]="labels.clearSearch" (click)="clear(box)">
          <mch-icon name="close" [size]="13" />
        </button>
      }
    </div>

    @if (query().trim().length >= minLength()) {
      <ul class="mch-search-results">
        @for (message of results(); track message.id) {
          <li>
            <button type="button" class="mch-search-hit" (click)="found.emit(message)">
              <span class="mch-search-hit-top">
                <!-- buscando DENTRO da conversa, repetir o nome dela em
                     cada resultado é ruído: quem está lá já sabe onde está -->
                @if (!conversationId()) {
                  <span class="mch-search-hit-where">{{ whereOf(message) }}</span>
                }
                <time class="mch-search-hit-time" [attr.datetime]="message.createdAt">
                  {{ timeOf(message.createdAt) }}
                </time>
              </span>
              <!-- O trecho que casou vem marcado: com busca por partes, um resultado
                   sem destaque deixaria o usuário procurando de novo. -->
              <!-- Blocos COLADOS de propósito: quebra de linha entre eles vira espaço no
                   texto renderizado ("o  relatório  do"). -->
              <span class="mch-search-hit-text"
                ><strong>{{ authorOf(message) }}:&nbsp;</strong>@for (segment of
                segmentsOf(message); track $index) {@if (segment.hit) {<mark>{{
                  segment.text
                }}</mark>} @else {{{ segment.text }}}}</span
              >
            </button>
          </li>
        } @empty {
          <li class="mch-search-empty">
            {{ loading() ? labels.searching : labels.searchNoMessages }}
          </li>
        }
      </ul>
    }
  `,
  styles: `
    /*
     * Some com o "x" NATIVO do input[type=search]: o componente já tem o seu
     * botão de limpar, e os dois juntos dariam dois "cancelar" na mesma caixa.
     * O tipo search fica pela semântica e pelo teclado.
     */
    input[type='search']::-webkit-search-cancel-button,
    input[type='search']::-webkit-search-decoration {
      appearance: none;
      -webkit-appearance: none;
    }

    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-search-box {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border: 1px solid var(--mch-border-strong, var(--color-border, #c9c4d4));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-search-box:focus-within {
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-search-box input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
    }

    .mch-search-box input:focus {
      outline: none;
    }

    .mch-search-box button {
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      display: inline-flex;
    }

    .mch-search-results {
      margin: 0;
      padding: 0;
      list-style: none;
      overflow-y: auto;
      max-height: 320px;
    }

    .mch-search-hit {
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: 100%;
      padding: 8px 10px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }

    .mch-search-hit:hover {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }

    .mch-search-hit:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-search-hit-top {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }

    .mch-search-hit-where {
      font-size: 0.8em;
      font-weight: 600;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-search-hit-time {
      font-size: 0.7em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-search-hit-text {
      font-size: 0.85em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .mch-search-hit-text mark {
      background: color-mix(in srgb, var(--mch-accent, var(--brand-primary, #5e35b1)) 22%, transparent);
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      border-radius: 3px;
      padding: 0 1px;
    }

    .mch-search-empty {
      padding: 12px;
      text-align: center;
      font-size: 0.85em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }
  `,
})
export class MosChatSearch implements OnDestroy {
  protected readonly labels = inject(MCH_LABELS);

  /** Sessão do motor — resolve nomes de conversa/autor nos resultados. */
  readonly engine = input.required<ChatEngine>();
  /**
   * Capability do host: alcança o histórico ANTIGO (o que não está na
   * memória). Ausente, a busca continua existindo — só que local.
   */
  readonly search = input<ChatSearchFn | null>(null);
  /** Escopo: presente = busca só nesta conversa. */
  readonly conversationId = input<string | null>(null);
  /** Sem valor, usa o texto do idioma corrente (MCH_LABELS). */
  readonly placeholder = input<string | null>(null);
  /** Mínimo de caracteres antes de consultar o servidor. */
  readonly minLength = input(2);
  readonly locale = input('pt-BR');
  /**
   * Põe o cursor no campo assim que o componente aparece. Ligado por quem
   * ABRE a busca por um botão (o painel): pedir para clicar de novo, no
   * campo que acabou de surgir, é um clique a mais sem motivo.
   */
  readonly autoFocus = input(false);

  /** Resultado escolhido — o host abre a conversa e destaca a mensagem. */
  readonly found = output<ChatMessage>();

  protected readonly query = signal('');
  /** O que o SERVIDOR devolveu (capability) — pode estar vazio. */
  private readonly serverResults = signal<readonly ChatMessage[]>([]);
  protected readonly loading = signal(false);

  private readonly state = engineState(this.engine);
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly injector = inject(Injector);
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;

  constructor() {
    // afterNextRender: no construtor o input ainda não existe no DOM
    afterNextRender(
      () => {
        if (this.autoFocus()) this.box()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  /**
   * O que a lib JÁ tem, casado de forma tolerante. Sai na frente do
   * servidor: aparece enquanto se digita, sem ida e volta.
   */
  private readonly localResults = computed<readonly ChatMessage[]>(() => {
    const q = this.query().trim();
    if (q.length < this.minLength()) return [];
    const scope = this.conversationId();
    // o estado guarda as mensagens POR CONVERSA (mapa), não numa lista só
    const porConversa = this.state().messages;
    const listas = scope ? [porConversa[scope] ?? []] : Object.values(porConversa);
    return listas
      .flat()
      .filter(
        (m) =>
          !m.deletedAt && (matchesSearch(m.text, q) || this.matchesAttachment(m, q)),
      )
      // mais recente primeiro: é a ordem em que a pessoa lembra
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  });

  /**
   * Local primeiro, servidor DEPOIS, sem repetir id. O servidor costuma
   * demorar e trazer o antigo; inverter a ordem faria o resultado que já
   * estava na tela pular de lugar quando a resposta chegasse.
   */
  protected readonly results = computed<readonly ChatMessage[]>(() => {
    const local = this.localResults();
    const vistos = new Set(local.map((m) => m.id));
    return [...local, ...this.serverResults().filter((m) => !vistos.has(m.id))];
  });

  protected segmentsOf(message: ChatMessage) {
    return highlightSegments(message.text ?? '', this.query());
  }

  /** Anexo casa pelo NOME do arquivo — "contrato.pdf" é o que se lembra. */
  private matchesAttachment(message: ChatMessage, query: string): boolean {
    return (message.attachments ?? []).some((a) => matchesSearch(a.name, query));
  }

  ngOnDestroy(): void {
    if (this.debounce) clearTimeout(this.debounce);
  }

  protected onInput(value: string): void {
    this.query.set(value); // o local já reage a isto, sem esperar nada
    if (this.debounce) clearTimeout(this.debounce);
    this.sequence++; // resposta em voo deixa de valer
    if (value.trim().length < this.minLength() || !this.search()) {
      this.serverResults.set([]);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.debounce = setTimeout(() => void this.run(value.trim()), 250);
  }

  protected clear(box: HTMLInputElement): void {
    box.value = '';
    this.onInput('');
  }

  protected whereOf(message: ChatMessage): string {
    const conversation = this.state().conversations.find(
      (c) => c.id === message.conversationId,
    );
    if (!conversation) return '';
    const me = this.state().currentUserId;
    return (
      conversation.title ??
      conversation.participants.find((p) => p.id !== me)?.name ??
      'Conversa'
    );
  }

  protected authorOf(message: ChatMessage): string {
    const conversation = this.state().conversations.find(
      (c) => c.id === message.conversationId,
    );
    return (
      conversation?.participants.find((p) => p.id === message.authorId)?.name ?? 'Alguém'
    );
  }

  protected timeOf(iso: string): string {
    return formatMessageTime(iso, this.locale());
  }

  /** Consulta o host; respostas fora de ordem são descartadas. */
  private async run(query: string): Promise<void> {
    const search = this.search();
    if (!search) return;
    const ticket = ++this.sequence;
    const conversationId = this.conversationId();
    try {
      const found = await search(query, conversationId ? { conversationId } : undefined);
      if (ticket !== this.sequence) return; // resposta velha
      this.serverResults.set(found);
    } catch {
      // servidor fora não apaga o que achamos aqui: o local continua valendo
      if (ticket === this.sequence) this.serverResults.set([]);
    } finally {
      if (ticket === this.sequence) this.loading.set(false);
    }
  }
}
