import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';

import {
  ChatAttachment,
  ChatEngine,
  ChatMessage,
  ChatParticipant,
  Conversation,
} from '@mosaicoo/chat/core';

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
import { MosChatConversationList } from '../list/mos-chat-conversation-list';
import { MosChatPeoplePicker, PeoplePickerMode } from '../shared/mos-chat-people-picker';
import { ChatUserDirectoryFn } from '../shared/user-directory';
import { MosChatWorkspace, WorkspaceLayout } from '../workspace/mos-chat-workspace';

/** Diretório de usuários do tenant — ver `ChatUserDirectoryFn`. */
export type { ChatUserDirectoryFn };

/**
 * Ações que o host pode DESLIGAR. Ausente/`undefined` = ligada.
 *
 * Não confundir com capability: `dm` ligado sem `listUsers` continua sem
 * botão — a feature diz "eu quero", a capability diz "eu consigo". Nunca
 * exibimos ação que não funciona.
 */
export interface ChatScreenFeatures extends ChatPanelFeatures {
  /** Iniciar conversa direta com uma pessoa. */
  dm?: boolean;
  /** Criar grupo/canal com várias pessoas. */
  groups?: boolean;
  /**
   * Arquivamento — o filtro "Arquivadas" na lista E o item Arquivar no ⋮
   * da conversa. Desliga o ASSUNTO, não um widget: um host que não arquiva
   * não quer o filtro nem a ação (herdado de `ChatPanelFeatures`).
   */
  archive?: boolean;
  /** Abrir várias conversas lado a lado (desligado = uma por vez). */
  workspace?: boolean;
  /** Busca — o campo na lista de conversas E a busca dentro da conversa. */
  search?: boolean;
  /** Paleta de tipos (diretas, grupos, avisos…) à esquerda da lista. */
  kinds?: boolean;
  /**
   * Superfície de fundo + cartão na lista. Ligado por padrão: sem isso, um
   * host que não pinte nada atrás fica com tudo na mesma cor. Desligue se
   * a sua tela já dá o enquadramento.
   */
  frame?: boolean;
}

type PickerMode = PeoplePickerMode;

/**
 * Abaixo disto a lista e a conversa não cabem lado a lado: a tela vira
 * mestre-detalhe (uma OU outra, com voltar).
 */
const COMPACT_MAX_WIDTH = 640;

/**
 * TELA DO PRODUTO — barra de ações + lista + workspace, montados.
 *
 * Existe porque a casca é genérica: antes desta tela, o host (e até o
 * playground do próprio produto) remontava na mão os mesmos três controles
 * — criar conversa, filtrar arquivadas, alternar multi-conversa. Dois hosts
 * viravam dois chats diferentes.
 *
 * O host contribui só com o que sabe (`listUsers`) e desliga o que não quer
 * (`features`). Quem precisar de casca própria continua compondo
 * `mos-chat-conversation-list` + `mos-chat-workspace` como antes: esta tela
 * é ADITIVA, não substitui as peças.
 */
@Component({
  selector: 'mos-chat-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MchIcon,
    MosChatConversationList,
    MosChatConversationPanel,
    MosChatPeoplePicker,
    MosChatWorkspace,
  ],
  host: {
    '[class.mch-framed]': 'features().frame !== false',
    '[class.mch-compact]': 'compact()',
    // no celular a lista e a conversa NÃO cabem juntas: quem manda na
    // troca é ter uma conversa escolhida de verdade (não o fallback)
    '[class.mch-has-active]': 'activeConversation() !== null',
  },
  template: `
    <header class="mch-bar">
      <div class="mch-bar-group">
        <!--
          Ícone de DOMÍNIO, não um "+" repetido: dois botões iguais com o
          mesmo sinal obrigam a ler o texto para diferenciar. O tonal
          marca qual é a ação principal — hierarquia do DS, não cor solta.
        -->
        @if (canCreateDm()) {
          <button type="button" class="mch-btn mch-btn-tonal" (click)="openPicker('dm')">
            <mch-icon name="user" [size]="17" />
            {{ labels.newConversation }}
          </button>
        }
        @if (canCreateGroup()) {
          <button type="button" class="mch-btn mch-btn-outline" (click)="openPicker('group')">
            <mch-icon name="users" [size]="17" />
            {{ labels.newGroup }}
          </button>
        }
      </div>

      <div class="mch-bar-group">
        <!--
          Chip de FILTRO no lugar de um checkbox: um filtro é um estado que se
          liga, não um formulário. O aria-pressed mantém a semântica para o leitor.
        -->
        @if (features().archive !== false) {
          <button
            type="button"
            class="mch-chip"
            [class.mch-on]="showArchived()"
            [attr.aria-pressed]="showArchived()"
            (click)="showArchived.set(!showArchived())"
          >
            <mch-icon name="archive" [size]="15" />
            {{ labels.archivedFilter }}
          </button>
        }
        <!--
          SEGMENTED: os dois modos ficam visíveis e o selecionado é
          evidente. O botão anterior exibia o estado ATUAL como rótulo —
          quem lia "Várias conversas" não sabia se aquilo era o que estava
          ligado ou o que aconteceria ao clicar.
        -->
        @if (!compact() && features().workspace !== false) {
          <div class="mch-seg" role="group" [attr.aria-label]="labels.layoutMode">
            <button
              type="button"
              [class.mch-on]="!multi()"
              [attr.aria-pressed]="!multi()"
              [title]="labels.singleConversation"
              [attr.aria-label]="labels.singleConversation"
              (click)="multi.set(false)"
            >
              <mch-icon name="layout-single" [size]="17" />
            </button>
            <button
              type="button"
              [class.mch-on]="multi()"
              [attr.aria-pressed]="multi()"
              [title]="labels.multiConversation"
              [attr.aria-label]="labels.multiConversation"
              (click)="multi.set(true)"
            >
              <mch-icon name="layout-grid" [size]="17" />
            </button>
          </div>
        }
      </div>
    </header>

    <div class="mch-body">
      <!-- landmarks de verdade: a lista é complementar, a conversa é o conteúdo -->
      <aside class="mch-aside">
        <mos-chat-conversation-list
          [engine]="engine()"
          [activeId]="activeId()"
          [showArchived]="showArchived()"
          [searchable]="features().search !== false"
          [kindRail]="features().kinds !== false"
          [search]="search()"
          [locale]="locale()"
          (select)="open($event)"
          (messageSelect)="onMessageSelect($event)"
        />
      </aside>

      <section class="mch-main">
        <!--
          VOLTAR — no celular a lista sai de cena para a conversa caber, e
          sem isto não haveria caminho de volta a não ser o botão do
          navegador (que sai da tela do chat inteira).
        -->
        @if (compact() && activeConversation()) {
          <button type="button" class="mch-back" (click)="voltarParaLista()">
            <mch-icon name="chevron-left" [size]="18" />
            {{ labels.backToList }}
          </button>
        }
        @if (multiOn()) {
          <mos-chat-workspace
            [engine]="engine()"
            [layout]="workspaceLayout()"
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
            [activeId]="activeId()"
            [highlight]="highlight()"
            (layoutChange)="applyLayout($event)"
            (typing)="typing.emit($event)"
            (loadOlder)="loadOlder.emit($event)"
            (left)="onLeft($event)"
          />
        } @else if (soloConversationId(); as conversationId) {
          <!--
            Uma conversa é o PAINEL, não um workspace de um painel só: sem
            barra de grade, sem fechar, sem arrastar. Não há o que
            organizar quando não há com quem dividir espaço.
          -->
          <mos-chat-conversation-panel
            class="mch-solo-panel"
            [engine]="engine()"
            [conversationId]="conversationId"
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
            [highlightMessageId]="highlightFor(conversationId)"
            (typing)="typing.emit($event)"
            (loadOlder)="loadOlder.emit($event)"
            (left)="onLeft($event)"
          />
        } @else {
          <p class="mch-empty">{{ labels.emptyWorkspace }}</p>
        }
      </section>
    </div>

    <!--
      O seletor de pessoas é COMPARTILHADO com o painel (ele também
      adiciona participante). Antes morava aqui dentro; duplicá-lo daria
      duas UIs para a mesma tarefa.
    -->
    @if (picker(); as mode) {
      <mos-chat-people-picker
        [listUsers]="listUsers()!"
        [mode]="mode"
        [title]="pickerTitle()"
        [exclude]="pickerExclude()"
        (picked)="onPicked($event)"
        (createdGroup)="createGroup($event)"
        (closed)="closePicker()"
      />
    }
  `,
  styles: `
    /*
     * MOLDURA — o que separa os quadros.
     *
     * Nem a lista nem o painel pintam o próprio fundo: a lib é neutra. Sem a
     * moldura, um host que não pinte nada atrás deixaria tudo na MESMA cor —
     * colunas se confundindo com o resto da tela. A tela pinta a superfície e
     * a lista vira cartão; quem não quiser desliga com features.frame: false.
     */
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      height: 100%;
      position: relative;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    :host(.mch-framed) {
      padding: var(--mch-gap, 12px);
      box-sizing: border-box;
      background: var(--mch-surface, var(--color-surface, #f4f5f7));
    }

    /* cartão só na LISTA: cada painel do workspace já tem o seu, e
       moldura sobre moldura vira caixa dentro de caixa */
    :host(.mch-framed) .mch-aside {
      padding: 8px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      box-sizing: border-box;
    }

    .mch-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-block-end: var(--mch-gap, 12px);
    }

    .mch-bar-group {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    /*
     * Botões, chip e segmented da barra: 40px de altura, raio 10 e texto
     * 500/13, sobre os tokens do chat.
     */
    .mch-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      height: 38px;
      padding: 0 16px;
      border: 1px solid transparent;
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: transparent;
      color: inherit;
      font-family: inherit;
      font-size: var(--mch-label-size, var(--type-body-md-size, 13px));
      font-weight: var(--mch-label-weight, var(--type-label-md-weight, 500));
      cursor: pointer;
      transition:
        background var(--mch-dur, 150ms) var(--mch-ease, ease),
        border-color var(--mch-dur, 150ms) var(--mch-ease, ease);
    }

    .mch-btn:focus-visible,
    .mch-chip:focus-visible,
    .mch-seg button:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    /* tonal = ação principal (kit mos-btn--tonal) */
    .mch-btn-tonal {
      background: var(--mch-accent-container, var(--color-primary-container, #ede7f6));
      color: var(--mch-on-accent-container, var(--color-on-primary-container, #2a1258));
    }

    .mch-btn-tonal:hover {
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 14%,
        var(--mch-accent-container, var(--color-primary-container, #ede7f6))
      );
    }

    .mch-btn-outline {
      border-color: var(--mch-border-strong, var(--color-border-strong, #cfcbd8));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-btn-outline:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    /* chip de filtro (kit mos-chip--filter): pill baixo, e o selecionado
       ganha container + anel, não só uma cor de texto */
    .mch-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 30px;
      padding: 0 12px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: 999px;
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font-family: inherit;
      font-size: 11.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background var(--mch-dur, 150ms) var(--mch-ease, ease);
    }

    .mch-chip:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-chip.mch-on {
      border-color: transparent;
      background: var(--mch-accent-container, var(--color-primary-container, #ede7f6));
      color: var(--mch-on-accent-container, var(--color-on-primary-container, #2a1258));
      box-shadow: inset 0 0 0 1px var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    /* segmented (kit mos-seg): trilho recuado, selecionado sobe */
    .mch-seg {
      display: inline-flex;
      gap: 4px;
      padding: 4px;
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-track, var(--color-panel-3, #f1f2f5));
    }

    .mch-seg button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 30px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      cursor: pointer;
    }

    .mch-seg button.mch-on {
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      box-shadow: var(--mch-elevation-1, 0 1px 3px rgba(20, 22, 30, 0.1));
    }

    /*
     * CELULAR — lista e conversa não cabem juntas, então é mestre-detalhe:
     * a lista ocupa tudo até escolherem uma conversa, e aí ela dá lugar ao
     * painel (com voltar). O limiar vem do compact(), de matchMedia, e não
     * de uma @media daqui: assim layout e comportamento não divergem.
     */
    .mch-back {
      display: none;
      align-items: center;
      gap: 4px;
      align-self: flex-start;
      margin-block-end: 6px;
      padding: 6px 10px 6px 6px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font: inherit;
      font-size: var(--mch-label-size, var(--type-body-md-size, 13px));
      font-weight: var(--mch-label-weight, 500);
      cursor: pointer;
    }

    :host(.mch-compact) .mch-back {
      display: inline-flex;
    }

    :host(.mch-compact) .mch-aside {
      flex: 1 1 auto;
    }

    :host(.mch-compact.mch-has-active) .mch-aside {
      display: none;
    }

    :host(.mch-compact:not(.mch-has-active)) .mch-main {
      display: none;
    }

    /* a barra empilha e os rótulos das ações ficam — é o que diz o que o
       ícone faz quando não há tooltip (não existe hover no toque) */
    :host(.mch-compact) .mch-bar {
      gap: 6px;
    }

    .mch-body {
      display: flex;
      min-height: 0;
      flex: 1;
      gap: var(--mch-gap, 12px);
    }

    .mch-aside {
      flex: 0 0 var(--mch-aside-width, 260px);
      min-width: 0;
      overflow: auto;
    }

    .mch-main {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
      overflow: auto;
    }

    .mch-main mos-chat-workspace {
      flex: 1;
      min-height: 0;
    }

    /*
     * Conversa única: aqui a moldura é DELA, porque não há workspace
     * desenhando painéis. No multi cada painel já tem a sua — moldura
     * sobre moldura vira caixa dentro de caixa.
     */
    .mch-solo-panel {
      flex: 1;
      min-height: 0;
      padding: 10px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      box-sizing: border-box;
    }

    .mch-empty {
      margin: auto;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font-size: 0.9em;
    }

  `,
})
export class MosChatScreen {
  protected readonly labels = inject(MCH_LABELS);

  constructor() {
    if (typeof matchMedia !== 'function') return; // SSR/jsdom
    const consulta = matchMedia(`(max-width: ${COMPACT_MAX_WIDTH}px)`);
    this.compact.set(consulta.matches);
    consulta.addEventListener('change', (evento) => this.compact.set(evento.matches));
  }

  /** Sessão do motor — o host cria (core+adapters via npm) e injeta. */
  readonly engine = input.required<ChatEngine>();
  readonly locale = input('pt-BR');

  /**
   * Capability do diretório de usuários. SEM ela, criar conversa/grupo
   * simplesmente não aparece — mesma regra de `upload`/`search`/`export`.
   */
  readonly listUsers = input<ChatUserDirectoryFn | null>(null);
  /**
   * Capability de TRANSCRIÇÃO de áudio — ver `transcribeAudio` no painel.
   * Ausente = o botão não aparece na bolha.
   */
  readonly transcribeAudio = input<((attachment: ChatAttachment) => Promise<string>) | null>(
    null,
  );

  /** O host desliga o que não quiser (ver `ChatScreenFeatures`). */
  readonly features = input<ChatScreenFeatures>({});

  /**
   * Layout do workspace. Opcional: sem binding a tela gerencia sozinha (e
   * o host que quiser persistir escuta `layoutChange` e devolve por aqui).
   */
  readonly layout = input<WorkspaceLayout | null>(null);

  /** Capabilities repassadas ao workspace/painéis (contratos já existentes). */
  readonly upload = input<((file: File) => Promise<ChatAttachment>) | null>(null);
  readonly search = input<ChatSearchFn | null>(null);
  readonly summarize = input<
    ((conversationId: string, messages: readonly ChatMessage[]) => Promise<string>) | null
  >(null);
  readonly exportConversation = input<
    ((conversationId: string, format: 'json' | 'md') => Promise<ChatExportFile>) | null
  >(null);
  /**
   * Adicionar participante a uma conversa JÁ aberta (⋮ do painel). Quando o
   * host não passa, a tela usa o próprio seletor — `listUsers` cobre os dois
   * casos e o host não precisa escrever diálogo nenhum.
   */
  readonly addParticipant = input<((conversationId: string) => void) | null>(null);
  /**
   * Teto de tamanho por anexo (padrão 25 MB — ver
   * `DEFAULT_MAX_ATTACHMENT_BYTES`). Alinhe ao que o SEU servidor aceita;
   * `0` desliga a checagem do cliente.
   */
  readonly maxAttachmentBytes = input(DEFAULT_MAX_ATTACHMENT_BYTES);
  /**
   * Teto de caracteres por mensagem (padrão 8.192 — ver
   * `DEFAULT_MAX_TEXT_CHARS`). Alinhe ao SEU servidor; `0` desliga.
   */
  readonly maxTextChars = input(DEFAULT_MAX_TEXT_CHARS);

  readonly highlight = input<{ conversationId: string; messageId: string } | null>(null);

  readonly layoutChange = output<WorkspaceLayout>();
  readonly conversationSelect = output<Conversation>();
  /**
   * Resultado de busca escolhido. A tela já abre a conversa; isto existe
   * porque destacar a mensagem depende do host (é ele que controla
   * `highlight`, compartilhado com o sino de avisos).
   */
  readonly messageSelect = output<ChatMessage>();
  readonly typing = output<string>();
  readonly loadOlder = output<string>();
  readonly left = output<string>();

  /**
   * Tela estreita (celular). Vem de `matchMedia`, não de uma `@media` no
   * CSS, porque o ponto de quebra decide COMPORTAMENTO além de layout:
   * multi-conversa é desligado de verdade, não só escondido. Duas
   * definições do mesmo limiar divergiriam na primeira alteração.
   */
  protected readonly compact = signal(false);

  private readonly state = engineState(this.engine);

  /**
   * Layout controlado COM fallback: espelha o input do host quando ele
   * existe e continua editável internamente. Assim a tela funciona sem
   * configuração e permanece controlável por quem persiste.
   */
  private readonly internalLayout = linkedSignal<WorkspaceLayout>(
    () => this.layout() ?? { panes: [] },
  );
  protected readonly workspaceLayout = this.internalLayout.asReadonly();

  protected readonly showArchived = signal(false);
  /**
   * Multi-conversa: ligado abre lado a lado, desligado troca a aberta.
   *
   * Começa DESLIGADO: a tela abre numa conversa só. Quem entra para
   * responder uma mensagem não recebe uma grade para desfazer; quem trabalha
   * com várias frentes liga o modo no segmented.
   */
  protected readonly multi = signal(false);
  /**
   * Modo EFETIVO. Desligar `features.workspace` não pode só esconder o
   * botão: se o host não quer multi-conversa, abrir uma segunda tem de
   * trocar o painel, não somar. Esconder o controle e manter o
   * comportamento seria desligar a interface, não a função.
   */
  protected readonly multiOn = computed(
    () => !this.compact() && this.features().workspace !== false && this.multi(),
  );
  /**
   * A conversa ESCOLHIDA — em qualquer modo. No multi, é ela (e não o último
   * painel aberto) que recebe o realce; sem isso, escolher na lista uma
   * conversa já aberta não mudaria nada na tela.
   */
  protected readonly activeConversation = signal<string | null>(null);

  protected readonly picker = signal<PickerMode | null>(null);
  /** Conversa que recebe o participante escolhido (fluxo do ⋮ do painel). */
  /** Descarta resposta fora de ordem (busca lenta de "a" sobre "ana"). */

  /**
   * Conversa em foco — a mesma nos dois modos: é ela que a lista realça, o
   * workspace destaca e o modo único exibe.
   *
   * A escolha do usuário manda. Sem escolha (primeira carga, layout vindo
   * do host), o painel mais recente serve de reserva: quem abre a tela sem
   * ter clicado em nada cai na última conversa que estava usando.
   */
  protected readonly activeId = computed(
    () => this.activeConversation() ?? this.workspaceLayout().panes.at(-1)?.conversationId ?? null,
  );

  /** No modo único é exatamente a conversa em foco. */
  protected readonly soloConversationId = this.activeId;

  protected readonly canCreateDm = computed(
    () => !!this.listUsers() && this.features().dm !== false,
  );
  protected readonly canCreateGroup = computed(
    () => !!this.listUsers() && this.features().groups !== false,
  );

  /**
   * Abrir uma conversa POR FORA — sino de avisos, resultado de busca do
   * host, "falar sobre este cartão" de outro módulo.
   *
   * É método (e não input) de propósito: o host mexer no `layout` direto
   * ignoraria o modo atual e abriria um segundo painel mesmo em "uma
   * conversa". Quem sabe o modo é a tela.
   */
  openConversation(conversationId: string): void {
    const conversation = this.state().conversations.find((c) => c.id === conversationId);
    if (conversation) this.open(conversation);
  }

  /**
   * Abre uma conversa respeitando o modo.
   *
   * No modo único o layout NÃO é tocado — é o que torna a alternância
   * REVERSÍVEL: religar o multi traz os painéis como estavam. Acumulasse
   * ali, a tela reabriria de uma vez tudo o que o usuário só espiou.
   */
  protected open(conversation: Conversation): void {
    const id = conversation.id;
    this.activeConversation.set(id);
    const panes = this.workspaceLayout().panes;
    if (this.multiOn() && !panes.some((pane) => pane.conversationId === id)) {
      this.applyLayout({ panes: [...panes, { conversationId: id, size: 'M' }] });
    }
    this.conversationSelect.emit(conversation);
  }

  /** Destaque só vale para a conversa a que a mensagem pertence. */
  protected highlightFor(conversationId: string): string | null {
    const highlight = this.highlight();
    return highlight?.conversationId === conversationId ? highlight.messageId : null;
  }

  protected onMessageSelect(message: ChatMessage): void {
    const conversation = this.state().conversations.find((c) => c.id === message.conversationId);
    if (conversation) this.open(conversation);
    this.messageSelect.emit(message);
  }

  protected applyLayout(layout: WorkspaceLayout): void {
    // No multi o layout é a verdade sobre o que está aberto: se o painel
    // foi FECHADO, a conversa não pode reaparecer ao trocar para o modo
    // único — o usuário mandou fechar.
    if (this.multiOn() && !layout.panes.some((p) => p.conversationId === this.activeConversation())) {
      this.activeConversation.set(null);
    }
    this.internalLayout.set(layout);
    this.layoutChange.emit(layout);
  }

  /** Celular: volta da conversa para a lista. */
  protected voltarParaLista(): void {
    this.activeConversation.set(null);
  }

  protected onLeft(conversationId: string): void {
    // sai do layout E da conversa única: a conversa não é mais nossa
    if (this.activeConversation() === conversationId) this.activeConversation.set(null);
    this.applyLayout({
      panes: this.workspaceLayout().panes.filter((p) => p.conversationId !== conversationId),
    });
    this.left.emit(conversationId);
  }

  // -- seletor de pessoas -----------------------------------------------------

  protected openPicker(mode: PickerMode): void {
    this.resetPicker(mode);
  }

  /**
   * O seletor da TELA só cria conversa (direta ou grupo). Adicionar
   * participante é do painel — ele usa o mesmo componente e conhece a
   * conversa em que está. Manter os dois caminhos aqui era duplicar a
   * mesma tarefa em dois lugares.
   */
  protected readonly pickerTitle = computed(() =>
    this.picker() === 'group' ? this.labels.newGroup : this.labels.newConversation,
  );

  /** Eu nunca apareço na busca de gente para conversar comigo mesmo. */
  protected readonly pickerExclude = computed(() => [this.state().currentUserId]);

  protected onPicked(person: ChatParticipant): void {
    this.startDm(person);
  }

  protected createGroup(grupo: { name: string; people: readonly ChatParticipant[] }): void {
    if (!grupo.people.length) return;
    const me = this.state().currentUserId;
    this.create({
      id: `grp-${this.newId()}`,
      kind: 'channel',
      title: grupo.name || this.labels.untitledGroup,
      participants: [
        { id: me, name: this.myName() },
        ...grupo.people.map((p) => ({ id: p.id, name: p.name, role: 'member' as const })),
      ],
    });
  }

  /** O seletor é recriado a cada abertura (estado zerado vem de graça). */
  private resetPicker(mode: PickerMode): void {
    this.picker.set(mode);
  }

  protected closePicker(): void {
    this.picker.set(null);
  }

  /**
   * DM tem id DETERMINÍSTICO pelos dois participantes: clicar de novo na
   * mesma pessoa reabre a conversa existente em vez de criar uma paralela
   * (duas DMs com a mesma pessoa é bug clássico de chat).
   */
  private startDm(person: ChatParticipant): void {
    const me = this.state().currentUserId;
    const id = `dm-${[me, person.id].sort().join('--')}`;
    const existing = this.state().conversations.find((c) => c.id === id);
    if (existing) {
      this.open(existing);
      this.closePicker();
      return;
    }
    this.create({
      id,
      kind: 'dm',
      participants: [
        { id: me, name: this.myName() },
        { id: person.id, name: person.name, role: 'member' },
      ],
    });
  }

  private create(conversation: Conversation): void {
    const result = this.engine().execute({ type: 'createConversation', conversation });
    this.closePicker();
    if (result.ok) this.open(conversation);
  }

  /** Nome do usuário atual conforme já conhecido em alguma conversa. */
  private myName(): string {
    const me = this.state().currentUserId;
    for (const conversation of this.state().conversations) {
      const found = conversation.participants.find((p) => p.id === me);
      if (found) return found.name;
    }
    return me;
  }

  /**
   * Id do lado do cliente — igual às mensagens (modelo otimista): a conversa
   * aparece antes de existir no servidor, então o back-end HONRA este id em
   * vez de devolver outro (docs/backend-contract.md).
   */
  private newId(): string {
    return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  }
}
