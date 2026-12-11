import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnDestroy,
  output,
  signal,
} from '@angular/core';

import { ChatEngine, ChatMessage, ChatParticipant, Conversation } from '@mosaicoo/chat/core';

import { formatMessageTime, initials } from '../message/format';
import { ChatSearchFn } from '../search/mos-chat-search';
import { engineState } from '../shared/engine-state';
import { MchIcon, MchIconName } from '../shared/mch-icon';
import { ChatUiLabels, MCH_LABELS } from '../shared/labels';
import { matchesSearch } from '../shared/text-match';

/**
 * Agrupamento por NATUREZA da conversa (paleta de tipos).
 *
 * Não é `Conversation.kind` cru: "avisos" é o canal com `broadcast`, que
 * no modelo é uma flag. O usuário raciocina por natureza — "grupo" e
 * "mural de avisos" são coisas diferentes, mesmo sendo ambos `channel`.
 */
export type ChatKindGroup = 'all' | 'dm' | 'group' | 'broadcast' | 'support' | 'ai' | 'entity';

interface KindGroupView {
  key: ChatKindGroup;
  icon: MchIconName;
  label: string;
  unread: number;
}

/** Ordem canônica: do mais pessoal ao mais automático. */
const GROUP_ORDER: readonly Exclude<ChatKindGroup, 'all'>[] = [
  'dm',
  'group',
  'broadcast',
  'support',
  'ai',
  'entity',
];

const GROUP_ICON: Record<ChatKindGroup, MchIconName> = {
  all: 'inbox',
  dm: 'user',
  group: 'users',
  broadcast: 'megaphone',
  support: 'headset',
  ai: 'sparkles',
  entity: 'link',
};

/** Só as chaves de texto simples — as parametrizadas são funções. */
type PlainLabelKey = {
  [K in keyof ChatUiLabels]: ChatUiLabels[K] extends string ? K : never;
}[keyof ChatUiLabels];

const GROUP_LABEL: Record<Exclude<ChatKindGroup, 'all'>, PlainLabelKey> = {
  dm: 'kindDm',
  group: 'kindGroup',
  broadcast: 'kindBroadcast',
  support: 'kindSupport',
  ai: 'kindAi',
  entity: 'kindEntity',
};

function groupOf(conversation: Conversation): Exclude<ChatKindGroup, 'all'> {
  if (conversation.broadcast) return 'broadcast';
  switch (conversation.kind) {
    case 'dm':
      return 'dm';
    case 'support':
      return 'support';
    case 'ai':
      return 'ai';
    case 'entity-thread':
      return 'entity';
    default:
      return 'group';
  }
}

/**
 * Lista de conversas — título, prévia da última mensagem, hora, badge de
 * não-lidas, presença (DMs) e BUSCA integrada no topo: digitar filtra as
 * conversas na hora e, quando o host tem a capability `search`, traz a
 * seção "Mensagens" com o histórico — os resultados substituem a lista,
 * nunca flutuam sobre a página.
 *
 * Ordenação por atividade vem do motor; aqui é só projeção + seleção.
 */
@Component({
  selector: 'mos-chat-conversation-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  template: `
    <div class="mch-shell">
      @if (showRail()) {
        <!--
          PALETA DE TIPOS — filtro por natureza da conversa. Só aparecem os
          tipos que EXISTEM: botão que leva a uma lista vazia é um beco sem
          saída. Ponto verde = há não-lida ali dentro; "Tudo" não ganha
          ponto porque acenderia sempre que qualquer outro acendesse (união
          não informa nada).
        -->
        <nav class="mch-rail" [attr.aria-label]="labels.kindRailTitle">
          @for (group of groups(); track group.key) {
            <button
              type="button"
              class="mch-rail-btn"
              [class.mch-on]="group.key === activeGroup()"
              [attr.aria-pressed]="group.key === activeGroup()"
              [attr.aria-label]="railLabel(group)"
              [title]="railLabel(group)"
              (click)="pickGroup(group.key)"
            >
              <mch-icon [name]="group.icon" [size]="18" />
              @if (group.unread) {
                <span class="mch-rail-dot" aria-hidden="true"></span>
              }
            </button>
          }
        </nav>
      }

      <div class="mch-column">
    @if (searchable()) {
      <div class="mch-list-search">
        <mch-icon name="search" [size]="15" />
        <input
          #searchBox
          type="search"
          [placeholder]="searchPlaceholder() ?? labels.searchListPlaceholder"
          [attr.aria-label]="searchPlaceholder() ?? labels.searchListPlaceholder"
          (input)="onSearchInput(searchBox.value)"
          (keydown.escape)="clearSearch(searchBox)"
        />
        @if (query()) {
          <button type="button" [attr.aria-label]="labels.clearSearch" (click)="clearSearch(searchBox)">
            <mch-icon name="close" [size]="13" />
          </button>
        }
      </div>
    }

    @if (query() && displayed().length) {
      <p class="mch-section">{{ labels.sectionConversations }}</p>
    }
    @for (conv of displayed(); track conv.id) {
      <button
        type="button"
        class="mch-item"
        [class.mch-active]="conv.id === activeId()"
        [class.mch-archived]="conv.archived"
        (click)="select.emit(conv)"
      >
        <span class="mch-avatar" aria-hidden="true">
          {{ initialsOf(conv) }}
          @if (presenceOf(conv); as presence) {
            <span class="mch-presence" [class.mch-online]="presence === 'online'"></span>
          }
        </span>
        <span class="mch-item-body">
          <span class="mch-item-top">
            <span class="mch-item-title">
              @if (conv.broadcast) {
                <mch-icon
                  class="mch-item-icon"
                  name="megaphone"
                  [size]="13"
                  [attr.aria-label]="labels.broadcastChannel"
                />
              }
              {{ titleOf(conv) }}
            </span>
            @if (conv.lastMessage; as last) {
              <time class="mch-item-time" [attr.datetime]="last.createdAt">
                {{ timeOf(last.createdAt) }}
              </time>
            }
          </span>
          <span class="mch-item-bottom">
            <span class="mch-item-preview">{{ previewOf(conv) }}</span>
            @if (conv.unreadCount) {
              <span class="mch-badge">{{ conv.unreadCount }}</span>
            }
            @if (conv.muted) {
              <mch-icon
                class="mch-item-pin"
                name="mute"
                [size]="13"
                [attr.aria-label]="labels.mutedChip"
              />
            }
            @if (conv.pinned) {
              <mch-icon class="mch-item-pin" name="pin" [size]="13" [attr.aria-label]="labels.pinned" />
            }
          </span>
        </span>
      </button>
    } @empty {
      @if (!query()) {
        <p class="mch-empty">{{ labels.emptyList }}</p>
      }
    }

    @if (query()) {
      @if (search()) {
        @if (hits().length) {
          <p class="mch-section">{{ labels.sectionMessages }}</p>
        }
        @for (hit of hits(); track hit.id) {
          <button type="button" class="mch-item" (click)="messageSelect.emit(hit)">
            <span class="mch-avatar" aria-hidden="true">{{ hitInitials(hit) }}</span>
            <span class="mch-item-body">
              <span class="mch-item-top">
                <span class="mch-item-title">{{ hitWhere(hit) }}</span>
                <time class="mch-item-time" [attr.datetime]="hit.createdAt">
                  {{ timeOf(hit.createdAt) }}
                </time>
              </span>
              <span class="mch-item-bottom">
                <span class="mch-item-preview">
                  <strong>{{ hitAuthor(hit) }}:</strong> {{ hit.text }}
                </span>
              </span>
            </span>
          </button>
        }
      }
      @if (!displayed().length && !hits().length) {
        <p class="mch-empty">
          {{ loading() ? labels.searching : labels.searchNothingFound }}
        </p>
      }
    }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-shell {
      display: flex;
      flex: 1;
      min-height: 0;
      gap: 6px;
    }

    .mch-column {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      min-height: 0;
      overflow-y: auto;
    }

    .mch-rail {
      display: flex;
      flex-direction: column;
      flex: none;
      gap: 4px;
      padding-block: 4px;
      border-inline-end: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      padding-inline-end: 6px;
    }

    .mch-rail-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      cursor: pointer;
    }

    .mch-rail-btn:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-rail-btn:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    /* selecionado: cor da marca + faixa lateral (não só cor — daltonismo) */
    .mch-rail-btn.mch-on {
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 12%,
        transparent
      );
    }

    .mch-rail-btn.mch-on::before {
      content: '';
      position: absolute;
      inset-inline-start: -6px;
      inset-block: 6px;
      width: 2px;
      border-radius: 2px;
      background: currentColor;
    }

    .mch-rail-dot {
      position: absolute;
      top: 5px;
      inset-inline-end: 5px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--mch-presence-online, #22c55e);
      box-shadow: 0 0 0 2px var(--mch-panel-bg, var(--color-panel, #fff));
    }

    .mch-list-search {
      display: flex;
      align-items: center;
      gap: 8px;
      margin: 4px 4px 8px;
      padding: 6px 10px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 4%, transparent);
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-list-search:focus-within {
      border-color: var(--mch-accent, var(--brand-primary, #5e35b1));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
    }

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

    .mch-list-search input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
      font-size: 0.85em;
    }

    .mch-list-search input:focus {
      outline: none;
    }

    .mch-list-search button {
      display: inline-flex;
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      padding: 0;
    }

    .mch-section {
      margin: 8px 12px 4px;
      font-size: 0.72em;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border: none;
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
      transition: background var(--mch-dur, 150ms) var(--mch-ease, ease);
    }

    .mch-item:hover {
      background: color-mix(in srgb, currentColor 6%, transparent);
    }

    .mch-item.mch-active {
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 14%,
        transparent
      );
    }

    .mch-item:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-item.mch-archived {
      opacity: 0.55;
    }

    .mch-avatar {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 18%,
        transparent
      );
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font-size: 0.8em;
      font-weight: 700;
    }

    .mch-presence {
      position: absolute;
      inset-block-end: 0;
      inset-inline-end: 0;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--mch-muted, var(--color-muted, #6f6a7c));
      border: 2px solid var(--mch-panel-bg, var(--color-panel, #fff));
    }

    .mch-presence.mch-online {
      background: var(--mch-presence-online, #1b6e3c);
    }

    .mch-item-body {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
      flex: 1;
    }

    .mch-item-top,
    .mch-item-bottom {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    /*
     * Rótulo do item, não título de página. Estava em 16px/600 — o MESMO
     * tamanho do título da conversa e mais pesado que qualquer coisa do
     * DS, que não passa de 500. Cada linha da lista competia com o
     * cabeçalho do painel.
     */
    .mch-item-title {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: var(--mch-label-size, var(--type-body-md-size, 13px));
      font-weight: var(--mch-label-weight, var(--type-label-md-weight, 500));
      line-height: var(--mch-label-lh, var(--type-title-md-lh, 1.25));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mch-item-icon {
      flex: none;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-item-time {
      flex: none;
      font-size: var(--mch-caption-size, var(--type-caption-size, 10.5px));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-item-preview {
      flex: 1;
      min-width: 0;
      font-size: var(--mch-body-size, var(--type-body-sm-size, 12px));
      line-height: var(--mch-body-lh, var(--type-body-sm-lh, 1.45));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .mch-badge {
      flex: none;
      min-width: 18px;
      padding: 1px 5px;
      border-radius: 999px;
      background: var(--mch-unread-bg, var(--brand-primary, #5e35b1));
      color: var(--mch-unread-fg, #fff);
      font-size: 0.7em;
      font-weight: 700;
      text-align: center;
    }

    /* fixada: alinhada à direita da linha de baixo, sob o horário */
    .mch-item-pin {
      flex: none;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-empty {
      margin: 24px 12px;
      text-align: center;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }
  `,
})
export class MosChatConversationList implements OnDestroy {
  protected readonly labels = inject(MCH_LABELS);

  /** Sessão do motor (o host cria e injeta; a lista só projeta). */
  readonly engine = input.required<ChatEngine>();
  /** Conversa em foco (realce visual). */
  readonly activeId = input<string | null>(null);
  /** Arquivadas ficam ocultas por padrão; ligue para exibi-las (esmaecidas). */
  readonly showArchived = input(false);
  /** Caixa de busca no topo da lista. */
  readonly searchable = input(true);
  /** Capability do host: liga a seção "Mensagens" (histórico via adapter). */
  readonly search = input<ChatSearchFn | null>(null);
  /** Sem valor, usa o texto do idioma corrente (MCH_LABELS). */
  readonly searchPlaceholder = input<string | null>(null);
  /** Paleta de tipos à esquerda da lista; o host pode desligar. */
  readonly kindRail = input(true);
  readonly locale = input('pt-BR');

  // eslint-disable-next-line @angular-eslint/no-output-native -- public API; renaming the output would break consumers
  readonly select = output<Conversation>();
  /** Resultado do histórico escolhido — o host abre e destaca a mensagem. */
  readonly messageSelect = output<ChatMessage>();

  protected readonly query = signal('');
  protected readonly hits = signal<readonly ChatMessage[]>([]);
  protected readonly loading = signal(false);

  private readonly state = engineState(this.engine);
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private sequence = 0;

  /** Tipo escolhido na paleta pelo usuário (não é estado derivado). */
  private readonly pickedGroup = signal<ChatKindGroup>('all');

  /** Conversas visíveis antes do filtro de tipo (regra de arquivadas). */
  private readonly visible = computed(() =>
    this.state().conversations.filter((c) => this.showArchived() || !c.archived),
  );

  /**
   * Tipos com pelo menos uma conversa, na ordem canônica, + "Tudo".
   * Tipo sem conversa não vira botão: levaria a uma lista vazia.
   */
  protected readonly groups = computed<readonly KindGroupView[]>(() => {
    const present = new Map<ChatKindGroup, number>();
    for (const conversation of this.visible()) {
      const key = groupOf(conversation);
      // silenciada entra no balde, mas NÃO no ponto: o ponto é alerta, e
      // quem silenciou pediu para não ser chamado
      const unread = conversation.muted ? 0 : (conversation.unreadCount ?? 0);
      present.set(key, (present.get(key) ?? 0) + unread);
    }
    const rest = GROUP_ORDER.filter((key) => present.has(key)).map((key) => ({
      key,
      icon: GROUP_ICON[key],
      label: this.labels[GROUP_LABEL[key]],
      unread: present.get(key) ?? 0,
    }));
    // "Tudo" nunca leva ponto: é a união, acenderia sempre que outro acendesse
    return [
      { key: 'all' as const, icon: GROUP_ICON.all, label: this.labels.kindAll, unread: 0 },
      ...rest,
    ];
  });

  /** A paleta some com um tipo só: filtrar por "o único que existe" é ruído. */
  protected readonly showRail = computed(() => this.kindRail() && this.groups().length > 2);

  /**
   * Tipo EFETIVO: o escolhido pode ter deixado de existir (última conversa
   * dele arquivada ou removida). Sem isto a lista ficaria vazia com o
   * botão correspondente já fora da paleta — sem saída pelo teclado ou mouse.
   */
  protected readonly activeGroup = computed<ChatKindGroup>(() => {
    const picked = this.pickedGroup();
    return this.groups().some((g) => g.key === picked) ? picked : 'all';
  });

  /** Sem busca: lista normal (arquivadas opcionais + tipo escolhido).
   * Buscando: filtro por título sobre TODAS (arquivadas e tipos inclusos —
   * quem busca quer achar, não quer lembrar em que aba estava). */
  protected readonly displayed = computed(() => {
    const needle = this.query().trim();
    if (needle) {
      return this.state().conversations.filter((c) => matchesSearch(this.titleOf(c), needle));
    }
    const group = this.activeGroup();
    const visible = this.visible();
    return group === 'all' ? visible : visible.filter((c) => groupOf(c) === group);
  });

  protected pickGroup(key: ChatKindGroup): void {
    this.pickedGroup.set(key);
  }

  /** Rótulo acessível: nome do tipo + quantas não-lidas (o ponto é visual). */
  protected railLabel(group: KindGroupView): string {
    return group.unread ? `${group.label} · ${this.labels.unreadCount(group.unread)}` : group.label;
  }

  ngOnDestroy(): void {
    if (this.debounce) clearTimeout(this.debounce);
  }

  protected onSearchInput(value: string): void {
    this.query.set(value);
    if (this.debounce) clearTimeout(this.debounce);
    if (!this.search() || value.trim().length < 2) {
      this.hits.set([]);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.debounce = setTimeout(() => void this.runSearch(value.trim()), 250);
  }

  protected clearSearch(box: HTMLInputElement): void {
    box.value = '';
    this.onSearchInput('');
  }

  /** DM sem título herda o nome do OUTRO participante. */
  protected titleOf(conversation: Conversation): string {
    return conversation.title ?? this.other(conversation)?.name ?? 'Conversa';
  }

  protected initialsOf(conversation: Conversation): string {
    return initials(this.titleOf(conversation));
  }

  protected presenceOf(conversation: Conversation): string | null {
    if (conversation.kind !== 'dm') return null;
    return this.other(conversation)?.presence ?? null;
  }

  protected previewOf(conversation: Conversation): string {
    const last = conversation.lastMessage;
    if (!last) return '';
    if (last.deletedAt) return this.labels.deletedMessage;
    if (last.text) return last.text;
    if (last.attachments?.length) return this.labels.attachment;
    return '';
  }

  protected timeOf(iso: string): string {
    return formatMessageTime(iso, this.locale());
  }

  protected hitWhere(message: ChatMessage): string {
    const conversation = this.byId(message.conversationId);
    return conversation ? this.titleOf(conversation) : '';
  }

  protected hitInitials(message: ChatMessage): string {
    return initials(this.hitWhere(message));
  }

  protected hitAuthor(message: ChatMessage): string {
    const conversation = this.byId(message.conversationId);
    return (
      conversation?.participants.find((p) => p.id === message.authorId)?.name ?? 'Alguém'
    );
  }

  private byId(conversationId: string): Conversation | undefined {
    return this.state().conversations.find((c) => c.id === conversationId);
  }

  private other(conversation: Conversation): ChatParticipant | undefined {
    const me = this.state().currentUserId;
    return conversation.participants.find((p) => p.id !== me);
  }

  /** Consulta o host; respostas fora de ordem são descartadas. */
  private async runSearch(query: string): Promise<void> {
    const search = this.search();
    if (!search) return;
    const ticket = ++this.sequence;
    try {
      const found = await search(query);
      if (ticket !== this.sequence) return; // resposta velha
      this.hits.set(found);
    } catch {
      if (ticket === this.sequence) this.hits.set([]);
    } finally {
      if (ticket === this.sequence) this.loading.set(false);
    }
  }
}
