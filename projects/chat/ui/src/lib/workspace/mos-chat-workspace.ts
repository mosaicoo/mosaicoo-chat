import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
} from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  viewChildren,
} from '@angular/core';

import { ChatAttachment, ChatEngine, ChatMessage, Conversation } from '@mosaicoo/chat/core';

import { ChatSearchFn } from '../search/mos-chat-search';

import { engineState } from '../shared/engine-state';
import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';
import {
  ChatExportFile,
  ChatPanelFeatures,
  DEFAULT_MAX_ATTACHMENT_BYTES,
  MosChatConversationPanel,
} from '../panel/mos-chat-conversation-panel';
import { DEFAULT_MAX_TEXT_CHARS } from '../composer/mos-chat-composer';
import { ChatUserDirectoryFn } from '../shared/user-directory';

/** Tamanho do painel no grid: S (monitorar), M (conversar), L (a importante). */
export type WorkspacePaneSize = 'S' | 'M' | 'L';

export interface WorkspacePane {
  conversationId: string;
  size: WorkspacePaneSize;
}

/** Layout 100% serializável (JSON) — o host persiste por usuário. */
export interface WorkspaceLayout {
  panes: WorkspacePane[];
}

const SIZES: WorkspacePaneSize[] = ['S', 'M', 'L'];

/**
 * Rola a área do workspace até o painel, quando ele está fora de vista.
 *
 * Feito na mão em vez de `scrollIntoView({block:'nearest'})` porque o
 * painel costuma ser MAIS ALTO que a área visível — e aí o `nearest`
 * alinha pela base, deixando de fora justamente o topo, onde ficam o
 * título e o cabeçalho da conversa.
 *
 * Painel já visível não se mexe: rolar à toa desorienta.
 */
function trazerParaAVista(el: HTMLElement): void {
  const area = areaRolavel(el);
  if (!area) return;
  const painel = el.getBoundingClientRect();
  const visivel = area.getBoundingClientRect();
  const acima = painel.top < visivel.top;
  const abaixo = painel.bottom > visivel.bottom;
  if (!acima && !abaixo) return;
  // mais alto que a área, ou saindo por cima: alinha pelo TOPO
  area.scrollTop +=
    acima || painel.height > visivel.height
      ? painel.top - visivel.top
      : painel.bottom - visivel.bottom;
}

/** Ancestral que realmente rola (o host decide onde o workspace vive). */
function areaRolavel(el: HTMLElement): HTMLElement | null {
  if (typeof getComputedStyle !== 'function') return null; // jsdom/SSR
  let node = el.parentElement;
  while (node) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * WORKSPACE MULTI-CONVERSA: várias conversas lado a lado, cada uma do
 * tamanho que a operação exige. N painéis independentes num grid
 * responsivo; redimensionar (−/＋), fechar e reordenar arrastando o
 * cabeçalho — CDK DragDrop com orientação `mixed` (grid que quebra linha).
 *
 * Controlado pelo host: `layout` entra por input e toda mudança sai por
 * `layoutChange` — persistência é decisão do host (localStorage, banco…).
 */
@Component({
  selector: 'mos-chat-workspace',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CdkDropList, CdkDrag, CdkDragHandle, MchIcon, MosChatConversationPanel],
  template: `
    <div
      class="mch-grid"
      cdkDropList
      cdkDropListOrientation="mixed"
      (cdkDropListDropped)="onDropped($event)"
    >
      @for (pane of panes(); track pane.conversationId; let i = $index) {
        <section
          cdkDrag
          #paneEl
          class="mch-pane"
          [class.mch-pane-active]="pane.conversationId === activeId()"
          [class.mch-size-s]="pane.size === 'S'"
          [class.mch-size-m]="pane.size === 'M'"
          [class.mch-size-l]="pane.size === 'L'"
        >
          <div class="mch-pane-bar" cdkDragHandle>
            <span class="mch-pane-title">{{ titleOf(pane.conversationId) }}</span>
            <span class="mch-pane-tools">
              <!-- com UMA conversa o tamanho não existe: ela ocupa tudo.
                   Botão que não muda nada é ruído (e mente ao usuário). -->
              @if (!solo()) {
                <button
                  type="button"
                  [title]="labels.paneShrink"
                  [disabled]="pane.size === 'S'"
                  (click)="resizePane(i, -1)"
                >
                  <mch-icon name="minus" [size]="13" />
                </button>
                <button
                  type="button"
                  [title]="labels.paneGrow"
                  [disabled]="pane.size === 'L'"
                  (click)="resizePane(i, 1)"
                >
                  <mch-icon name="plus" [size]="13" />
                </button>
              }
              <button type="button" [title]="labels.paneClose" (click)="closePane(i)">
                <mch-icon name="close" [size]="13" />
              </button>
            </span>
          </div>
          <mos-chat-conversation-panel
            class="mch-pane-panel"
            [engine]="engine()"
            [conversationId]="pane.conversationId"
            [locale]="locale()"
            [upload]="upload()"
            [search]="search()"
            [summarize]="summarize()"
            [exportConversation]="exportConversation()"
            [addParticipant]="addParticipant()"
            [maxAttachmentBytes]="maxAttachmentBytes()"
            [maxTextChars]="maxTextChars()"
            [listUsers]="listUsers()"
            [transcribeAudio]="transcribeAudio()"
            [features]="features()"
            (left)="left.emit($event)"
            [highlightMessageId]="highlightFor(pane.conversationId)"
            (typing)="typing.emit($event)"
            (loadOlder)="loadOlder.emit($event)"
          />
        </section>
      } @empty {
        <p class="mch-empty">{{ labels.emptyWorkspace }}</p>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
    }

    .mch-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
      grid-auto-rows: 150px;
      grid-auto-flow: dense;
      gap: var(--mch-gap, 12px);
    }

    .mch-pane {
      display: flex;
      flex-direction: column;
      min-height: 0;
      min-width: 0;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      padding: 10px;
      transition: box-shadow var(--mch-dur, 150ms) var(--mch-ease, ease);
    }

    /* o painel em foco se distingue pelo anel da marca, não por cor de
       fundo: fundo diferente brigaria com as bolhas lá dentro */
    .mch-pane-active {
      border-color: var(--mch-accent, var(--brand-primary, #5e35b1));
      box-shadow: inset 0 0 0 1px var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-size-s {
      grid-row: span 2;
    }

    .mch-size-m {
      grid-row: span 3;
    }

    .mch-size-l {
      grid-column: span 2;
      grid-row: span 3;
    }

    /*
     * SOLO — uma conversa só ocupa o workspace INTEIRO: a grade normal é
     * auto-fill de 320px, e um painel sozinho ficaria numa coluna estreita.
     * Aqui a grade vira 1x1 e o painel anula o span do tamanho — tamanho não
     * tem sentido quando não há com quem dividir espaço.
     *
     * O seletor é de HOST (e não da grade) porque a altura precisa subir até
     * ele: senão a grade continua com as linhas de 150px e sobra espaço
     * embaixo. Multi-painel não é afetado.
     */
    :host(.mch-solo) {
      height: 100%;
    }

    :host(.mch-solo) .mch-grid {
      height: 100%;
      grid-template-columns: 1fr;
      grid-auto-rows: minmax(0, 1fr);
    }

    :host(.mch-solo) .mch-pane {
      grid-column: 1 / -1;
      grid-row: auto;
    }

    /* estados do CDK: fantasma no lugar de origem + prévia que acompanha */
    .mch-pane.cdk-drag-placeholder {
      opacity: 0.35;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-pane.cdk-drag-preview {
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
    }

    .mch-pane-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-block-end: 6px;
      cursor: grab;
      user-select: none;
    }

    /* mesmo excesso do resto: 700 num rótulo de barra. O DS trata texto
       maiúsculo pequeno como overline — 500 com tracking, não negrito. */
    .mch-pane-title {
      font-size: var(--mch-overline-size, var(--type-label-sm-size, 11px));
      font-weight: var(--mch-overline-weight, var(--type-label-sm-weight, 500));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      text-transform: uppercase;
      letter-spacing: var(--mch-overline-track, var(--type-label-sm-track, 0.2px));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mch-pane-tools {
      display: inline-flex;
      gap: 2px;
    }

    .mch-pane-tools button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font: inherit;
      line-height: 1;
      cursor: pointer;
    }

    .mch-pane-tools button:hover:not(:disabled) {
      background: color-mix(in srgb, currentColor 10%, transparent);
    }

    .mch-pane-tools button:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .mch-pane-tools button:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-pane-panel {
      flex: 1;
      min-height: 0;
    }

    .mch-empty {
      grid-column: 1 / -1;
      margin: 48px auto;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }
  `,
  host: { '[class.mch-solo]': 'solo()' },
})
export class MosChatWorkspace {
  protected readonly labels = inject(MCH_LABELS);

  /** Sessão do motor (o host cria e injeta). */
  readonly engine = input.required<ChatEngine>();
  /** Layout controlado pelo host — serializável; persistência é dele. */
  readonly layout = input.required<WorkspaceLayout>();
  readonly locale = input('pt-BR');
  /** Capability de anexos repassada aos painéis (contrato do painel). */
  readonly upload = input<((file: File) => Promise<ChatAttachment>) | null>(null);
  /** Capability de busca repassada aos painéis. */
  readonly search = input<ChatSearchFn | null>(null);
  /** Capability de IA (resumo) repassada aos painéis. */
  readonly summarize = input<
    | ((conversationId: string, messages: readonly ChatMessage[]) => Promise<string>)
    | null
  >(null);
  /** Capability de exportação repassada aos painéis. */
  readonly exportConversation = input<
    | ((conversationId: string, format: 'json' | 'md') => Promise<ChatExportFile>)
    | null
  >(null);
  /** Seletor de participantes do host, repassado aos painéis. */
  readonly addParticipant = input<((conversationId: string) => void) | null>(null);
  /** Teto de anexo repassado aos painéis (0 desliga a checagem). */
  readonly maxAttachmentBytes = input(DEFAULT_MAX_ATTACHMENT_BYTES);
  /**
   * Teto de caracteres por mensagem (padrão 8.192 — ver
   * `DEFAULT_MAX_TEXT_CHARS`). Alinhe ao SEU servidor; `0` desliga.
   */
  readonly maxTextChars = input(DEFAULT_MAX_TEXT_CHARS);
  /** Diretório do tenant — habilita o seletor de participantes do painel. */
  readonly listUsers = input<ChatUserDirectoryFn | null>(null);
  /**
   * Capability de TRANSCRIÇÃO de áudio — ver `transcribeAudio` no painel.
   * Ausente = o botão não aparece na bolha.
   */
  readonly transcribeAudio = input<((attachment: ChatAttachment) => Promise<string>) | null>(
    null,
  );
  /** Ações do painel que o host desliga (ver `ChatPanelFeatures`). */
  readonly features = input<ChatPanelFeatures>({});
  /**
   * Painel em foco: com vários painéis abertos, escolher na lista uma
   * conversa JÁ aberta precisa mudar algo visível — o painel ganha o realce
   * e é trazido à vista.
   */
  readonly activeId = input<string | null>(null);
  /** Mensagem a destacar (vinda do sino/busca do host) no painel dela. */
  readonly highlight = input<{ conversationId: string; messageId: string } | null>(null);

  /** Toda mudança (tamanho/fechar/reordenar) sai aqui para o host gravar. */
  readonly layoutChange = output<WorkspaceLayout>();
  /** Repasses dos painéis internos (mesmos contratos do painel). */
  readonly typing = output<string>();
  readonly loadOlder = output<string>();
  /** O usuário saiu de uma conversa — o host fecha o painel/atualiza. */
  readonly left = output<string>();

  private readonly paneEls = viewChildren<ElementRef<HTMLElement>>('paneEl');

  constructor() {
    /*
     * Escolheu uma conversa que está fora da área visível do workspace?
     * Rola até ela. `nearest` de propósito: painel já visível não se
     * mexe — rolar à toa desorienta mais do que ajuda.
     */
    effect(() => {
      const id = this.activeId();
      if (!id) return;
      const index = this.panes().findIndex((pane) => pane.conversationId === id);
      const el = index >= 0 ? this.paneEls()[index]?.nativeElement : null;
      if (el) trazerParaAVista(el);
    });
  }

  private readonly state = engineState(this.engine);
  private readonly byId = computed(() => {
    const map = new Map<string, Conversation>();
    for (const c of this.state().conversations) map.set(c.id, c);
    return map;
  });

  /**
   * Painéis EFETIVOS: o layout persistido do host pode citar conversa que
   * não existe mais (apagada, sem acesso, id antigo). Esses painéis não
   * renderizam e somem do layout na próxima mudança (auto-limpeza) — nunca
   * exibimos id cru na tela.
   */
  protected readonly panes = computed(() =>
    this.layout().panes.filter((pane) => this.byId().has(pane.conversationId)),
  );

  /**
   * Uma conversa só: ela ocupa o workspace inteiro e os controles de
   * tamanho somem (ver a CSS `:host(.mch-solo)`).
   */
  protected readonly solo = computed(() => this.panes().length === 1);

  /** Destaque só vale para o painel da conversa correspondente. */
  protected highlightFor(conversationId: string): string | null {
    const highlight = this.highlight();
    return highlight?.conversationId === conversationId ? highlight.messageId : null;
  }

  protected titleOf(conversationId: string): string {
    const conversation = this.byId().get(conversationId);
    if (!conversation) return conversationId;
    if (conversation.title) return conversation.title;
    const me = this.state().currentUserId;
    return conversation.participants.find((p) => p.id !== me)?.name ?? 'Conversa';
  }

  protected resizePane(index: number, delta: 1 | -1): void {
    const panes = this.panes().map((pane, i) => {
      if (i !== index) return pane;
      const next = SIZES[SIZES.indexOf(pane.size) + delta];
      return next ? { ...pane, size: next } : pane;
    });
    this.layoutChange.emit({ panes });
  }

  protected closePane(index: number): void {
    this.layoutChange.emit({ panes: this.panes().filter((_, i) => i !== index) });
  }

  /** Reordenação via CDK (cabeçalho é o handle; orientação mixed). */
  protected onDropped(event: CdkDragDrop<unknown>): void {
    if (event.previousIndex === event.currentIndex) return;
    const panes = [...this.panes()];
    const [moved] = panes.splice(event.previousIndex, 1);
    panes.splice(event.currentIndex, 0, moved);
    this.layoutChange.emit({ panes });
  }
}
