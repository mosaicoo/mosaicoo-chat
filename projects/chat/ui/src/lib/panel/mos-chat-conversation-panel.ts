import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import {
  ChatAttachment,
  ChatEngine,
  ChatMessage,
  ChatParticipant,
  Conversation,
} from '@mosaicoo/chat/core';

import { DEFAULT_MAX_TEXT_CHARS, MosChatComposer } from '../composer/mos-chat-composer';
import { initials } from '../message/format';
import { ChatTranscript, MosChatMessage, QuotedPreview } from '../message/mos-chat-message';
import { ChatSearchFn, MosChatSearch } from '../search/mos-chat-search';
import { engineState } from '../shared/engine-state';
import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';
import { MosChatPeoplePicker } from '../shared/mos-chat-people-picker';
import { ChatUserDirectoryFn } from '../shared/user-directory';

/**
 * Quantas mensagens ficam no DOM por vez (e o passo de "anteriores").
 * 200 mantém o relayout na casa de poucos milissegundos e cobre uma sessão
 * inteira de conversa — ninguém rola 200 mensagens sem querer.
 */
const MESSAGE_WINDOW = 200;

/**
 * Ações do painel que o host pode DESLIGAR. Ausente/`undefined` = ligada.
 *
 * Mesma distinção da tela: **capability** é "eu consigo" (a função existe),
 * **feature** é "eu quero". `upload` ausente já esconde o 📎; isto aqui é
 * para o host que CONSEGUE e mesmo assim não quer a ação na interface.
 */
export interface ChatPanelFeatures {
  /** Painel de participantes (item do ⋮). */
  participants?: boolean;
  /** Botão "Adicionar participante" dentro do painel de participantes. */
  addParticipant?: boolean;
  /** Silenciar/dessilenciar — preferência pessoal. */
  mute?: boolean;
  /** Fixar no topo da lista. */
  pin?: boolean;
  /** Renomear a conversa (só aparece para quem administra). */
  rename?: boolean;
  /** Arquivar/desarquivar a conversa. */
  archive?: boolean;
  /** Sair da conversa. */
  leave?: boolean;
  /** Exportar histórico (md/json) — precisa também da capability. */
  export?: boolean;
  /** Buscar dentro da conversa — precisa também da capability. */
  search?: boolean;
  /** Galeria de arquivos da conversa (🗂). */
  files?: boolean;
}

/**
 * Teto padrão por anexo: 25 MiB (25 × 1024 × 1024 bytes).
 *
 * Recusar no cliente mostra o nome do arquivo e o motivo antes de gastar um
 * upload inteiro. O host ajusta com [maxAttachmentBytes] e deve alinhar o
 * valor ao que o servidor dele aceita — quem recusa de verdade é o servidor.
 */
export const DEFAULT_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

/** Tamanho legível para a mensagem de recusa (MB, ou kB abaixo de 1 MB). */
function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} kB`;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

/** Mesmo dia no fuso do usuário (ISO cru compararia UTC e erraria a virada). */
function sameDay(a: string, b: string): boolean {
  const first = new Date(a);
  const second = new Date(b);
  return (
    first.getFullYear() === second.getFullYear() &&
    first.getMonth() === second.getMonth() &&
    first.getDate() === second.getDate()
  );
}

/**
 * Painel de conversa — cabeçalho, mensagens (rolagem grudada no fim +
 * paginação "anteriores"), ações por mensagem (responder/reagir/editar/
 * apagar) e composer. Toda mutação vai por comando do motor; a política
 * (autor, broadcast, read-only) é do core — aqui só se reflete.
 */
@Component({
  selector: 'mos-chat-conversation-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // a janela mudou de tamanho: a posição medida não vale mais
  host: { '(window:resize)': 'closeMsgMenu()' },
  imports: [MchIcon, MosChatComposer, MosChatMessage, MosChatPeoplePicker, MosChatSearch],
  template: `
    @if (conversation(); as conv) {
      <header class="mch-header">
        <span class="mch-avatar" aria-hidden="true">{{ headerInitials() }}</span>
        <div class="mch-header-text">
          @if (renaming()) {
            <input
              #renameBox
              class="mch-rename-input"
              type="text"
              [value]="conv.title ?? ''"
              [attr.aria-label]="labels.renameInputLabel"
              (keydown.enter)="confirmRename(renameBox.value)"
              (keydown.escape)="renaming.set(false)"
              (blur)="confirmRename(renameBox.value)"
            />
          } @else {
            <h2>
              {{ title() }}
              @if (conv.archived) {
                <span class="mch-chip">{{ labels.archivedChip }}</span>
              }
            </h2>
          }
          <p aria-live="polite">{{ subtitle() }}</p>
        </div>
        <span class="mch-header-tools">
          @if (summarize() && messages().length) {
            <button
              type="button"
              class="mch-header-tool"
              [class.mch-header-tool-active]="!!summary()"
              [title]="labels.summarize"
              [disabled]="summarizing()"
              (click)="runSummarize()"
            >
              <mch-icon name="sparkles" />
            </button>
          }
          <!-- sem a capability do host a busca continua existindo: ela
               varre o que já está na memória (0.21.0) -->
          @if (features().search !== false) {
            <button
              type="button"
              class="mch-header-tool"
              [class.mch-header-tool-active]="searchOpen()"
              [title]="labels.searchInConversation"
              (click)="toggleSearch()"
            >
              <mch-icon name="search" />
            </button>
          }
          @if (features().pin !== false) {
            <button
              type="button"
              class="mch-header-tool"
              [class.mch-header-tool-active]="conv.pinned"
              [title]="conv.pinned ? labels.unpinFromTop : labels.pinToTop"
              (click)="togglePin()"
            >
              <mch-icon name="pin" />
            </button>
          }
          @if (features().files !== false) {
            <button
              type="button"
              class="mch-header-tool"
              [class.mch-header-tool-active]="galleryOpen()"
              [title]="labels.conversationFiles"
              (click)="galleryOpen.set(!galleryOpen())"
            >
              <mch-icon name="folder" />
            </button>
          }
          <!-- o menu existe SEMPRE: silenciar é de qualquer participante,
               inclusive em DM, onde não há gestão nenhuma -->
          <button
            type="button"
            class="mch-header-tool"
            #tresPontos
            [title]="labels.conversationOptions"
            aria-haspopup="menu"
            [attr.aria-expanded]="menuOpen()"
            (click)="toggleMenu(tresPontos)"
          >
            <mch-icon name="menu" />
          </button>
          @if (menuOpen()) {
            <!-- Pointer shortcut; Escape is handled on the menu or viewer. -->
            <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
            <div class="mch-menu-backdrop" (click)="closeMenu()"></div>
            <div
              class="mch-menu mch-conv-menu"
              role="menu"
              tabindex="-1"
              #menuEl
              [style.top.px]="menuPos()?.top ?? 0"
              [style.left.px]="menuPos()?.left ?? 0"
              [style.visibility]="menuPos() ? 'visible' : 'hidden'"
              (keydown.escape)="closeMenu()"
            >
              @if (conv.kind !== 'dm' && features().participants !== false) {
                <button type="button" role="menuitem" (click)="openParticipants()">
                  <mch-icon name="menu" [size]="14" /> {{ labels.participantsTitle }}
                </button>
              }
              <!-- preferência PESSOAL: qualquer participante, inclusive em DM -->
              @if (features().mute !== false) {
                <button type="button" role="menuitem" (click)="toggleMute()">
                  <mch-icon name="mute" [size]="14" />
                  {{ conv.muted ? labels.unmute : labels.mute }}
                </button>
              }
              @if (canManage()) {
                @if (features().rename !== false) {
                  <button type="button" role="menuitem" (click)="startRename()">
                    <mch-icon name="edit" [size]="14" /> {{ labels.rename }}
                  </button>
                }
                @if (features().archive !== false) {
                  <button type="button" role="menuitem" (click)="toggleArchive()">
                    <mch-icon name="archive" [size]="14" />
                    {{ conv.archived ? labels.unarchive : labels.archive }}
                  </button>
                }
              }
              @if (canLeave() && features().leave !== false) {
                <button type="button" role="menuitem" (click)="leave()">
                  <mch-icon name="close" [size]="14" /> {{ labels.leaveConversation }}
                </button>
              }
              @if (features().export !== false && exportConversation(); as exportFn) {
                <button type="button" role="menuitem" (click)="runExport('md')">
                  <mch-icon name="folder" [size]="14" /> {{ labels.exportMarkdown }}
                </button>
                <button type="button" role="menuitem" (click)="runExport('json')">
                  <mch-icon name="folder" [size]="14" /> {{ labels.exportJson }}
                </button>
              }
            </div>
          }
        </span>
      </header>

      @if (summarizing() || summary()) {
        <aside class="mch-summary" aria-live="polite">
          <span class="mch-summary-head">
            <mch-icon name="sparkles" [size]="13" />
            <strong>{{ labels.summaryTitle }}</strong>
            @if (summary()) {
              <button
                type="button"
                [attr.aria-label]="labels.closeSummary"
                (click)="summary.set(null)"
              >
                <mch-icon name="close" [size]="12" />
              </button>
            }
          </span>
          <span class="mch-summary-text">{{ summary() ?? labels.summarizing }}</span>
        </aside>
      }

      @if (galleryOpen()) {
        <div class="mch-gallery">
          @for (att of galleryAttachments(); track att.id) {
            @if (att.kind === 'image' && att.url) {
              <button
                type="button"
                class="mch-gallery-thumb-btn"
                [attr.aria-label]="labels.openImage(att.name)"
                (click)="openViewer(att)"
              >
                <img class="mch-gallery-thumb" [src]="att.url" [alt]="att.name" loading="lazy" />
              </button>
            } @else {
              <a
                class="mch-gallery-file"
                [attr.href]="att.url ?? null"
                target="_blank"
                rel="noopener"
                ><mch-icon name="attach" [size]="14" /> {{ att.name }}</a
              >
            }
          } @empty {
            <p class="mch-empty">{{ labels.noFiles }}</p>
          }
        </div>
      } @else if (searchOpen()) {
        <div class="mch-search-pane">
          <mos-chat-search
            [engine]="engine()"
            [search]="search()"
            [conversationId]="conversationId()"
            [locale]="locale()"
            [placeholder]="labels.searchInConversationPlaceholder"
            [autoFocus]="true"
            (found)="onSearchHit($event)"
          />
        </div>
      } @else if (participantsOpen()) {
        <div class="mch-people">
          <!-- Cabeçalho com fechar: a saída fica onde o usuário está olhando,
               sem exigir reabrir o menu ⋮. -->
          <header class="mch-people-head">
            <strong>{{ labels.participantsTitle }}</strong>
            <button
              type="button"
              [title]="labels.close"
              [attr.aria-label]="labels.close"
              (click)="participantsOpen.set(false)"
            >
              <mch-icon name="close" [size]="15" />
            </button>
          </header>
          @for (p of conv.participants; track p.id) {
            <div class="mch-person">
              <span class="mch-person-avatar" aria-hidden="true">{{ initialsOf(p) }}</span>
              <span class="mch-person-name">
                {{ p.name }}
                @if (p.id === me()) {
                  <span class="mch-chip">{{ labels.you }}</span>
                }
              </span>

              <!-- papel: só o OWNER muda, e nunca o próprio (regra do core).
                   Conceder "dono" TRANSFERE a posse — o atual vira admin. -->
              @if (canSetRole(p)) {
                <select
                  class="mch-person-role"
                  [attr.aria-label]="labels.roleOf(p.name)"
                  [value]="p.role ?? 'member'"
                  (change)="changeRole(p, $any($event.target).value)"
                >
                  <option value="owner">{{ labels.roleOwner }}</option>
                  <option value="admin">{{ labels.roleAdmin }}</option>
                  <option value="member">{{ labels.roleMember }}</option>
                </select>
              } @else {
                <span class="mch-chip">{{ roleLabel(p) }}</span>
              }

              @if (canRemove(p)) {
                <button
                  type="button"
                  class="mch-person-remove"
                  [title]="labels.removeParticipant"
                  (click)="removeParticipant(p)"
                >
                  <mch-icon name="trash" [size]="14" />
                </button>
              }
            </div>
          }

          @if (addParticipantFn(); as pick) {
            <button type="button" class="mch-person-add" (click)="pick(conv.id)">
              <mch-icon name="plus" [size]="14" /> {{ labels.addParticipant }}
            </button>
          }
        </div>
      } @else {

      <div class="mch-scroll" #scroll (scroll)="onScroll()">
        @if (hasHiddenOlder() || hasMore()) {
          <button type="button" class="mch-older" (click)="showOlder(conv.id)">
            {{ labels.loadOlder }}
          </button>
        }
        @for (m of visibleMessages(); track m.id; let i = $index) {
          @if (daySeparator(i); as dia) {
            <p class="mch-day">{{ dia }}</p>
          }
          <div
            class="mch-row"
            [attr.data-message-id]="m.id"
            [class.mch-row-own]="m.authorId === me()"
            [class.mch-row-highlight]="m.id === highlighted()"
          >
            <mos-chat-message
              [message]="m"
              [author]="authorOf(m.authorId)"
              [own]="m.authorId === me()"
              [showAuthor]="conv.kind !== 'dm'"
              [quoted]="quotedFor(m)"
              [mentionNames]="mentionNamesFor(m)"
              [locale]="locale()"
              [canTranscribe]="!!transcribeAudio()"
              [transcripts]="transcripts()"
              (attachmentOpen)="openViewer($event)"
              (transcribe)="runTranscribe($event)"
            >
            @if (!m.deletedAt && !actionsHidden()) {
              <!-- Uma seta em vez de uma régua de botões: um alvo só, que não rouba
                   largura da bolha nem cresce a cada ação nova. -->
              <button
                type="button"
                class="mch-msg-more"
                #seta
                [title]="labels.messageActions"
                [attr.aria-label]="labels.messageActions"
                aria-haspopup="menu"
                [attr.aria-expanded]="msgMenu() === m.id"
                (click)="toggleMsgMenu(m.id, seta)"
              >
                <mch-icon name="chevron-down" [size]="14" />
              </button>
              @if (msgMenu() === m.id) {
                <!-- Pointer shortcut; Escape is handled on the menu or viewer. -->
                <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
                <div class="mch-menu-backdrop" (click)="closeMsgMenu()"></div>
                <div
                  class="mch-menu mch-msg-menu"
                  role="menu"
                  tabindex="-1"
                  #msgMenuEl
                  [style.top.px]="msgMenuPos()?.top ?? 0"
                  [style.left.px]="msgMenuPos()?.left ?? 0"
                  [style.visibility]="msgMenuPos() ? 'visible' : 'hidden'"
                  (keydown.escape)="closeMsgMenu()"
                >
                  @if (confirmingDelete()) {
                    <p class="mch-confirm">{{ labels.confirmDeleteMessage }}</p>
                    <button
                      type="button"
                      role="menuitem"
                      class="mch-danger"
                      (click)="remove(m)"
                    >
                      <mch-icon name="trash" [size]="14" /> {{ labels.confirm }}
                    </button>
                    <button type="button" role="menuitem" (click)="cancelDelete()">
                      {{ labels.cancel }}
                    </button>
                  } @else {
                    <!-- reagir é o gesto mais frequente: fica a um clique, antes do menu -->
                    <div class="mch-quick-react">
                      @for (emoji of quickReactions; track emoji) {
                        <button
                          type="button"
                          [attr.aria-label]="emoji"
                          [title]="emoji"
                          (click)="reactWith(m, emoji)"
                        >
                          {{ emoji }}
                        </button>
                      }
                    </div>
                    @if (!readOnlyNotice()) {
                      <button type="button" role="menuitem" (click)="startReply(m)">
                        <mch-icon name="reply" [size]="14" /> {{ labels.reply }}
                      </button>
                    }
                    @if (m.text && canCopy) {
                      <button type="button" role="menuitem" (click)="copy(m)">
                        <mch-icon name="folder" [size]="14" /> {{ labels.copy }}
                      </button>
                    }
                    @if (forwardTargets().length) {
                      <button type="button" role="menuitem" (click)="startForward(m)">
                        <mch-icon name="forward" [size]="14" /> {{ labels.forwardAction }}
                      </button>
                    }
                    @if (m.authorId === me() && !readOnlyNotice()) {
                      @if (m.status === 'failed') {
                        <button type="button" role="menuitem" (click)="resend(m)">
                          <mch-icon name="retry" [size]="14" /> {{ labels.resend }}
                        </button>
                      }
                      <button type="button" role="menuitem" (click)="startEdit(m)">
                        <mch-icon name="edit" [size]="14" /> {{ labels.edit }}
                      </button>
                      <button type="button" role="menuitem" (click)="askDelete()">
                        <mch-icon name="trash" [size]="14" /> {{ labels.remove }}
                      </button>
                    }
                  }
                </div>
              }
            }
            </mos-chat-message>
          </div>
        } @empty {
          <p class="mch-empty">{{ labels.emptyConversation }}</p>
        }
      </div>
      }

      @if (forwarding(); as source) {
        <div class="mch-forward-bar">
          <span class="mch-forward-label">{{ labels.forwardTo }}</span>
          <select #fwdTarget class="mch-forward-select" [attr.aria-label]="labels.forwardTo">
            @for (target of forwardTargets(); track target.id) {
              <option [value]="target.id">{{ targetTitle(target) }}</option>
            }
          </select>
          <button type="button" (click)="confirmForward(fwdTarget.value)">{{ labels.send }}</button>
          <button type="button" class="mch-forward-cancel" (click)="forwarding.set(null)">
            {{ labels.cancel }}
          </button>
        </div>
      }

      @if (pending().length) {
        <div class="mch-pending">
          @for (att of pending(); track att.id) {
            <span class="mch-pending-chip">
              <mch-icon [name]="att.kind === 'audio' ? 'mic' : 'attach'" [size]="12" />
              {{ att.name }}
              <button
                type="button"
                [attr.aria-label]="labels.removeAttachment"
                (click)="removePending(att.id)"
              >
                <mch-icon name="close" [size]="12" />
              </button>
            </span>
          }
        </div>
      }

      @if (readOnlyNotice(); as notice) {
        <p class="mch-notice">{{ notice }}</p>
      } @else {
        <mos-chat-composer
          [replyTo]="replyTo()"
          [replyAuthor]="replyAuthorName()"
          [editing]="editing()"
          [canAttach]="!!upload()"
          [canRecord]="!!upload()"
          [allowEmpty]="pending().length > 0"
          [maxTextChars]="maxTextChars()"
          [mentionCandidates]="mentionCandidates()"
          [draft]="draft()"
          (draftChange)="saveDraft($event)"
          (submitted)="onSubmit($event)"
          (typed)="onTyped()"
          (filesPicked)="onFiles($event)"
          (recorded)="onRecorded($event)"
          (cancelReply)="replyTo.set(null)"
          (cancelEdit)="editing.set(null)"
        />
      }
    } @else {
      <p class="mch-empty mch-empty-panel">{{ labels.selectConversation }}</p>
    }

    @if (viewing(); as atual) {
      <!--
        Visualizador de imagem. Vive no PAINEL (e não na bolha) porque
        navega entre TODAS as imagens da conversa — a bolha só conhece as
        próprias. Fecha no fundo, no ✕ e no Esc; as setas andam.
      -->
      <div
        class="mch-viewer"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="labels.imageViewer"
        tabindex="-1"
        #viewer
        (click)="closeViewer()"
        (keydown.escape)="closeViewer()"
        (keydown.arrowleft)="stepViewer(-1)"
        (keydown.arrowright)="stepViewer(1)"
      >
        <!-- Pointer shortcut; Escape is handled on the menu or viewer. -->
        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
        <header class="mch-viewer-bar" (click)="$event.stopPropagation()">
          <span class="mch-viewer-name">{{ atual.name }}</span>
          @if (viewerImages().length > 1) {
            <span class="mch-viewer-count">
              {{ labels.imagePosition(viewerIndex() + 1, viewerImages().length) }}
            </span>
          }
          <button type="button" [title]="labels.downloadImage" (click)="downloadImage(atual)">
            <mch-icon name="download" [size]="16" />
          </button>
          <button type="button" [title]="labels.close" (click)="closeViewer()">
            <mch-icon name="close" [size]="16" />
          </button>
        </header>

        @if (viewerImages().length > 1) {
          <button
            type="button"
            class="mch-viewer-nav mch-viewer-prev"
            [title]="labels.previousImage"
            (click)="$event.stopPropagation(); stepViewer(-1)"
          >
            <mch-icon name="chevron-left" [size]="22" />
          </button>
          <button
            type="button"
            class="mch-viewer-nav mch-viewer-next"
            [title]="labels.nextImage"
            (click)="$event.stopPropagation(); stepViewer(1)"
          >
            <mch-icon name="chevron-right" [size]="22" />
          </button>
        }

        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
        <img
          class="mch-viewer-image"
          [src]="atual.url"
          [alt]="atual.name"
          (click)="$event.stopPropagation()"
        />

        @if (viewerError()) {
          <p class="mch-viewer-error" role="status">{{ labels.downloadFailed }}</p>
        }
      </div>
    }

    <!--
      Seletor PRÓPRIO para adicionar participante: o mesmo componente que a
      tela usa. Sem ele, o painel avulso só tinha o caminho da função do
      host — e cada host escrevia (ou não escrevia) o seu.
    -->
    @if (picking() && listUsers(); as diretorio) {
      <mos-chat-people-picker
        [listUsers]="diretorio"
        mode="add"
        [title]="labels.addParticipant"
        [exclude]="pickerExclude()"
        (picked)="onPicked($event)"
        (closed)="picking.set(false)"
      />
    }
  `,
  styles: `
    :host {
      position: relative; /* âncora do visualizador de imagem */
      display: flex;
      flex-direction: column;
      min-height: 0;
      height: 100%;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-header {
      display: flex;
      align-items: center;
      gap: 10px;
      padding-block-end: 10px;
      border-block-end: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
    }

    .mch-avatar {
      display: inline-flex;
      align-items: center;
      justify-content: center;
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

    /*
     * Peso explícito: sem ele o h2 herda o bold (700) do navegador. A escala
     * tipográfica para em 500 neste nível (title-md 16/500).
     */
    .mch-header-text h2 {
      margin: 0;
      font-size: var(--mch-title-size, var(--type-title-md-size, 16px));
      font-weight: var(--mch-title-weight, var(--type-title-md-weight, 500));
      line-height: var(--mch-title-lh, var(--type-title-md-lh, 1.25));
    }

    .mch-header-text p {
      margin: 0;
      font-size: var(--mch-body-size, var(--type-body-sm-size, 12px));
      line-height: var(--mch-body-lh, var(--type-body-sm-lh, 1.45));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-chip {
      margin-inline-start: 6px;
      padding: 1px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font-size: 0.68rem;
      font-weight: 500;
      vertical-align: middle;
    }

    .mch-scroll {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: var(--mch-message-gap, 6px);
      padding-block: var(--mch-gap, 12px);
    }

    .mch-older {
      align-self: center;
      margin-block-end: 6px;
      padding: 4px 12px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: 999px;
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font: inherit;
      font-size: 0.78em;
      cursor: pointer;
    }

    .mch-viewer {
      position: absolute;
      inset: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.82);
    }

    .mch-viewer:focus {
      outline: none;
    }

    .mch-viewer-image {
      max-width: 92%;
      max-height: 80%;
      object-fit: contain;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      cursor: default;
    }

    .mch-viewer-bar {
      position: absolute;
      inset-block-start: 0;
      inset-inline: 0;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 12px;
      color: #fff;
      background: linear-gradient(rgba(0, 0, 0, 0.55), transparent);
    }

    .mch-viewer-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 0.85em;
    }

    .mch-viewer-count {
      flex: none;
      font-size: 0.78em;
      opacity: 0.75;
    }

    .mch-viewer-bar button,
    .mch-viewer-nav {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 32px;
      height: 32px;
      border: none;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.12);
      color: #fff;
      cursor: pointer;
    }

    .mch-viewer-bar button:hover,
    .mch-viewer-nav:hover {
      background: rgba(255, 255, 255, 0.24);
    }

    .mch-viewer-bar button:focus-visible,
    .mch-viewer-nav:focus-visible {
      outline: 2px solid #fff;
      outline-offset: 2px;
    }

    .mch-viewer-nav {
      position: absolute;
      width: 38px;
      height: 38px;
    }

    .mch-viewer-prev {
      inset-inline-start: 10px;
    }

    .mch-viewer-next {
      inset-inline-end: 10px;
    }

    .mch-viewer-error {
      position: absolute;
      inset-block-end: 16px;
      margin: 0;
      padding: 6px 12px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.7);
      color: #fff;
      font-size: 0.85em;
    }

    .mch-gallery-thumb-btn {
      padding: 0;
      border: none;
      background: none;
      line-height: 0;
      cursor: zoom-in;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
    }

    .mch-gallery-thumb-btn:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-day {
      align-self: center;
      margin: 10px auto 6px;
      padding: 2px 10px;
      border-radius: 999px;
      background: var(--mch-surface, var(--color-surface, #efedf3));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font-size: 0.75em;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }

    .mch-row {
      position: relative; /* âncora do menu da mensagem */
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .mch-row-own {
      flex-direction: row-reverse;
    }

    /* destaque temporário ao chegar por aviso/busca */
    .mch-row-highlight {
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 16%,
        transparent
      );
      transition: background var(--mch-dur, 150ms) var(--mch-ease, ease);
    }

    .mch-summary {
      display: flex;
      flex-direction: column;
      gap: 4px;
      margin-block-start: 8px;
      padding: 8px 12px;
      border-inline-start: 3px solid var(--mch-accent, var(--brand-primary, #5e35b1));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 8%,
        transparent
      );
      font-size: 0.85em;
    }

    .mch-summary-head {
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-summary-head button {
      margin-inline-start: auto;
      display: inline-flex;
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      padding: 0;
    }

    .mch-summary-text {
      white-space: pre-wrap;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-search-pane {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding-block: var(--mch-gap, 12px);
    }

    .mch-row mos-chat-message {
      flex: 1;
      min-width: 0;
    }

    /*
     * A seta só aparece com o ponteiro (ou o foco) sobre a mensagem: numa
     * conversa longa, dezenas de setas visíveis viram poluição. O focus-within
     * garante o caminho por teclado; com o menu ABERTO ela fica, senão o alvo
     * some debaixo do próprio clique.
     */
    .mch-msg-more {
      position: absolute;
      inset-block-start: 2px;
      inset-inline-end: 2px;
      z-index: 1;
      display: none;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      cursor: pointer;
    }

    .mch-row:hover .mch-msg-more,
    .mch-row:focus-within .mch-msg-more,
    .mch-msg-more[aria-expanded='true'] {
      display: inline-flex;
    }

    /*
     * TOQUE não tem hover — e sem hover a seta nunca aparecia, deixando o
     * menu da mensagem INALCANÇÁVEL no celular. Aqui ela fica sempre
     * visível e ganha alvo de 32px (o mínimo confortável do dedo; 22px
     * era medida de ponteiro).
     */
    @media (hover: none) {
      .mch-msg-more {
        display: inline-flex;
        width: 32px;
        height: 32px;
        opacity: 0.75;
      }
    }

    .mch-msg-more:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-msg-more:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    /*
     * FIXO na janela, não na bolha: como absolute, o menu seria recortado pelo
     * overflow da área de rolagem e pela borda do painel. A posição é calculada
     * em positionMsgMenu().
     */
    /* dupla classe de propósito: .mch-menu vem depois no arquivo e, com a
       mesma especificidade, o position absolute dela venceria por ordem */
    .mch-menu.mch-conv-menu {
      position: fixed;
      inset-block-start: 0;
      inset-inline-start: 0;
      inset-inline-end: auto;
      max-height: 80vh;
      overflow-y: auto;
    }

    .mch-menu.mch-msg-menu {
      position: fixed;
      inset-block-start: 0;
      inset-inline-start: 0;
      inset-inline-end: auto;
      max-height: 80vh;
      overflow-y: auto;
    }

    .mch-quick-react {
      display: flex;
      gap: 2px;
      padding-block-end: 4px;
      margin-block-end: 4px;
      border-block-end: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
    }

    .mch-quick-react button {
      border: none;
      background: transparent;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      padding: 2px 4px;
      font-size: 1.05em;
      line-height: 1.2;
      cursor: pointer;
    }

    .mch-quick-react button:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-confirm {
      margin: 2px 8px 6px;
      font-size: 0.85em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-menu button.mch-danger {
      color: var(--mch-danger, #b3261e);
    }

    .mch-header-tools {
      position: relative;
      margin-inline-start: auto;
      display: inline-flex;
      gap: 4px;
    }

    .mch-header-tool {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font: inherit;
      cursor: pointer;
    }

    .mch-rename-input {
      width: 100%;
      padding: 4px 8px;
      border: 1px solid var(--mch-accent, var(--brand-primary, #5e35b1));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
      font-weight: 600;
    }

    .mch-menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 3;
    }

    .mch-menu {
      position: absolute;
      inset-block-start: calc(100% + 4px);
      inset-inline-end: 0;
      z-index: 4;
      display: flex;
      flex-direction: column;
      min-width: 160px;
      padding: 4px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.15);
    }

    .mch-menu button {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 8px 10px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
      font-size: 0.85em;
      text-align: start;
      cursor: pointer;
    }

    .mch-menu button:hover {
      background: color-mix(in srgb, currentColor 8%, transparent);
    }

    .mch-header-tool-active {
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 14%,
        transparent
      );
    }

    .mch-gallery {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
      gap: 8px;
      align-content: start;
      padding-block: var(--mch-gap, 12px);
    }

    .mch-gallery-thumb {
      width: 100%;
      aspect-ratio: 1;
      object-fit: cover;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
    }

    .mch-gallery-file {
      display: flex;
      align-items: center;
      padding: 8px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      color: inherit;
      font-size: 0.8em;
      overflow-wrap: anywhere;
    }

    /* -- participantes ------------------------------------------------ */
    .mch-people {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 4px;
      padding: 10px;
      overflow: auto;
    }

    .mch-people-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 4px 8px;
      border-block-end: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      margin-block-end: 6px;
    }

    .mch-people-head button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      cursor: pointer;
    }

    .mch-people-head button:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-people-head button:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-person {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 6px 8px;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
    }

    .mch-person:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.04));
    }

    .mch-person-avatar {
      display: grid;
      place-items: center;
      width: 30px;
      height: 30px;
      font-size: 0.72em;
      font-weight: 600;
      color: var(--mch-on-accent, #fff);
      background: var(--mch-accent, var(--color-primary, #5e35b1));
      border-radius: 50%;
      flex: none;
    }

    .mch-person-name {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .mch-person-role {
      font: inherit;
      font-size: 0.78em;
      padding: 2px 4px;
      color: inherit;
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
    }

    .mch-person-remove,
    .mch-person-add {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      color: inherit;
      background: none;
      border: 0;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      cursor: pointer;
    }

    .mch-person-remove:hover,
    .mch-person-add:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-person-add {
      align-self: flex-start;
      margin-top: 4px;
      font-size: 0.85em;
      border: 1px dashed var(--mch-border, var(--color-border, #e3e0ea));
    }

    .mch-gallery .mch-empty {
      grid-column: 1 / -1;
    }

    .mch-forward-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px 10px;
      border-inline-start: 3px solid var(--mch-accent, var(--brand-primary, #5e35b1));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: color-mix(in srgb, currentColor 6%, transparent);
      font-size: 0.85em;
    }

    .mch-forward-label {
      font-weight: 600;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-forward-select {
      flex: 1;
      min-width: 0;
      padding: 4px 8px;
      border: 1px solid var(--mch-border-strong, var(--color-border, #c9c4d4));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: inherit;
      font: inherit;
    }

    .mch-forward-bar button {
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      padding: 4px 10px;
      background: var(--mch-accent, var(--brand-primary, #5e35b1));
      color: var(--mch-accent-contrast, #fff);
      font: inherit;
      cursor: pointer;
    }

    .mch-forward-bar .mch-forward-cancel {
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-pending {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .mch-pending-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 3px 10px;
      border-radius: 999px;
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 14%,
        transparent
      );
      font-size: 0.8em;
    }

    .mch-pending-chip button {
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      cursor: pointer;
      opacity: 0.7;
    }

    .mch-notice {
      margin: 0;
      padding: 10px 14px;
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: color-mix(in srgb, currentColor 6%, transparent);
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font-size: 0.85em;
      text-align: center;
    }

    .mch-empty {
      margin: auto;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }
  `,
})
export class MosChatConversationPanel {
  protected readonly labels = inject(MCH_LABELS);
  private readonly injector = inject(Injector);

  /** Sessão do motor (o host cria e injeta). */
  readonly engine = input.required<ChatEngine>();
  readonly conversationId = input.required<string>();
  /** Há histórico anterior? (o host sabe, via loadHistory dos adapters). */
  readonly hasMore = input(false);
  readonly locale = input('pt-BR');
  /** Capability de anexos: função de upload do host (adapter). Ausente =
   * anexar/gravar ocultos (docs/backend-contract.md — o back-end armazena, a lib
   * consome a URL). */
  readonly upload = input<((file: File) => Promise<ChatAttachment>) | null>(null);
  /** Capability de busca (adapter.search). Ausente = lupa oculta. */
  readonly search = input<ChatSearchFn | null>(null);
  /** Capability de IA: resume a janela carregada da conversa —
   * normalmente o gateway LLM do host. Ausente = ✨ oculto. */
  readonly summarize = input<
    | ((conversationId: string, messages: readonly ChatMessage[]) => Promise<string>)
    | null
  >(null);
  /** Mensagem a destacar (vinda de aviso/busca do host) — rola até ela. */
  readonly highlightMessageId = input<string | null>(null);
  /**
   * Seletor de participantes do próprio host. Tem precedência sobre o seletor
   * da lib (aberto com [listUsers]). Sem nenhum dos dois, o botão de adicionar
   * não existe.
   */
  readonly addParticipant = input<((conversationId: string) => void) | null>(null);
  /**
   * Diretório do tenant. Com ele, o painel abre o SEU seletor e o botão de
   * adicionar aparece sem o host escrever nada — é a mesma capability da
   * tela. `addParticipant` continua tendo precedência para quem quer o
   * seletor da própria casa.
   */
  readonly listUsers = input<ChatUserDirectoryFn | null>(null);
  /** Ações do painel que o host desliga (ver `ChatPanelFeatures`). */
  readonly features = input<ChatPanelFeatures>({});
  /**
   * Teto de tamanho por anexo. `0` desliga a checagem do cliente, para o
   * host que prefere deixar a decisão inteira com o servidor.
   */
  readonly maxAttachmentBytes = input(DEFAULT_MAX_ATTACHMENT_BYTES);
  /**
   * Teto de caracteres por mensagem (padrão 8.192 — ver
   * `DEFAULT_MAX_TEXT_CHARS`). Alinhe ao SEU servidor; `0` desliga.
   */
  readonly maxTextChars = input(DEFAULT_MAX_TEXT_CHARS);
  /**
   * Capability de TRANSCRIÇÃO de áudio (0.21.0): recebe o anexo e devolve
   * o texto falado. Quem transcreve é o host — o modelo de fala (Whisper e
   * afins) mora no servidor dele, junto com o arquivo. Ausente = o botão
   * não existe na bolha.
   *
   * Não há caminho de navegador para isto: a Web Speech API escuta o
   * MICROFONE ao vivo, não transcreve um arquivo gravado. Prometer
   * transcrição sem servidor seria mentir.
   */
  readonly transcribeAudio = input<((attachment: ChatAttachment) => Promise<string>) | null>(
    null,
  );

  /** O usuário saiu da conversa — o host fecha o painel/atualiza a lista. */
  readonly left = output<string>();
  /**
   * Capability de EXPORTAÇÃO: normalmente `adapter.exportConversation`.
   * Ausente = a opção não aparece no menu. Quem monta o arquivo é o back-end:
   * ele tem o histórico inteiro, a sessão só tem a janela carregada.
   */
  readonly exportConversation = input<
    | ((conversationId: string, format: 'json' | 'md') => Promise<ChatExportFile>)
    | null
  >(null);

  /** Pedido de página anterior — o host chama loadHistory e atualiza hasMore. */
  readonly loadOlder = output<string>();
  /** O usuário está digitando aqui (throttled) — o host repassa ao
   * `transport.sendTyping`. */
  readonly typing = output<string>();

  protected readonly replyTo = signal<ChatMessage | null>(null);
  protected readonly editing = signal<ChatMessage | null>(null);
  /** Anexos já enviados ao storage, aguardando o send (chips no composer). */
  protected readonly pending = signal<ChatAttachment[]>([]);
  /** Mensagem em encaminhamento (barra de destino aberta). */
  protected readonly forwarding = signal<ChatMessage | null>(null);
  /** Vista de arquivos da conversa no lugar das mensagens. */
  protected readonly galleryOpen = signal(false);
  /** Seletor de pessoas aberto (adicionar participante). */
  protected readonly picking = signal(false);

  /**
   * Capability EFETIVA de adicionar: a função do host quando existe;
   * senão, o nosso seletor — desde que haja diretório e a feature esteja
   * ligada. Sem nenhum dos dois o botão não existe (regra da lib: ação que
   * não funciona não aparece).
   */
  protected readonly addParticipantFn = computed<((conversationId: string) => void) | null>(
    () => {
      if (this.features().addParticipant === false) return null;
      // o core exige `manage-participants` (owner/admin): mostrar o botão
      // para um membro comum era oferecer uma ação que o motor recusa em
      // silêncio — a regra da lib é não exibir o que não funciona
      if (!this.canManage()) return null;
      const doHost = this.addParticipant();
      if (doHost) return doHost;
      if (!this.listUsers()) return null;
      return () => this.picking.set(true);
    },
  );

  /** Eu e quem já está na conversa ficam fora da busca. */
  protected readonly pickerExclude = computed(() => {
    const conversa = this.conversation();
    return [this.state().currentUserId, ...(conversa?.participants.map((p) => p.id) ?? [])];
  });

  /** Adiciona de fato: o painel conhece o motor, o seletor não. */
  protected onPicked(person: ChatParticipant): void {
    const conversa = this.conversation();
    if (!conversa) return;
    this.engine().execute({
      type: 'addParticipant',
      conversationId: conversa.id,
      participant: { id: person.id, name: person.name, role: 'member' },
    });
    this.picking.set(false);
  }
  /** Menu ⋮ de opções da conversa (renomear/arquivar). */
  protected readonly menuOpen = signal(false);
  /** Busca dentro desta conversa no lugar das mensagens. */
  protected readonly searchOpen = signal(false);
  /**
   * Transcrições por id de ANEXO, da sessão. Não persistem: a lib não
   * escreve na mensagem (o texto do áudio é do host — se ele quiser
   * guardar, guarda no `meta` dele e manda pronto).
   */
  protected readonly transcripts = signal<Readonly<Record<string, ChatTranscript>>>({});
  /** Lista de participantes no lugar das mensagens. */
  protected readonly participantsOpen = signal(false);
  /** Resumo da conversa (capability de IA). */
  protected readonly summary = signal<string | null>(null);
  protected readonly summarizing = signal(false);
  /** Mensagem em destaque temporário (~2,5s). */
  protected readonly highlighted = signal<string | null>(null);
  /** Última mensagem alcançada pela busca DESTE painel (estica a janela). */
  private readonly alvoDaBusca = linkedSignal<string | null>(() => {
    this.conversationId(); // trocar de conversa esquece o alvo
    return null;
  });
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  /** Edição inline do título no cabeçalho. */
  protected readonly renaming = signal(false);
  /** Aviso transitório no subtítulo (ex.: limite de fixadas). */
  protected readonly flash = signal<string | null>(null);
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  /** Quem está digitando nesta conversa (efêmero, expira em ~4s). */
  protected readonly typingName = signal<string | null>(null);
  private typingTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTypingSent = 0;

  private readonly state = engineState(this.engine);
  private readonly scroll = viewChild<ElementRef<HTMLDivElement>>('scroll');
  private readonly renameBox = viewChild<ElementRef<HTMLInputElement>>('renameBox');
  private pinned = true;

  protected readonly me = computed(() => this.state().currentUserId);
  protected readonly conversation = computed<Conversation | undefined>(() =>
    this.state().conversations.find((c) => c.id === this.conversationId()),
  );
  protected readonly messages = computed<readonly ChatMessage[]>(
    () => this.state().messages[this.conversationId()] ?? [],
  );

  /**
   * JANELA DE RENDERIZAÇÃO: só as últimas MESSAGE_WINDOW mensagens vão ao DOM.
   * Como o painel cola no fim, o relayout de uma conversa longa seria pago a
   * cada mensagem nova (5.000 mensagens ≈ 145 ms por mensagem).
   *
   * Não é virtualização de viewport: altura VARIÁVEL brigaria com colar no
   * fim, paginar para trás sem pular e rolar até uma mensagem específica.
   */
  private readonly windowSize = linkedSignal(() => {
    this.conversationId(); // trocar de conversa recomeça a janela
    return MESSAGE_WINDOW;
  });

  /**
   * As mensagens que realmente vão ao DOM: as últimas da janela, ESTICADA
   * quando o destaque (sino/busca) aponta para uma mensagem mais antiga —
   * senão o host mandaria rolar até um elemento que não existe.
   */
  protected readonly visibleMessages = computed<readonly ChatMessage[]>(() => {
    const all = this.messages();
    const size = this.windowSize();
    if (all.length <= size) return all;
    let start = all.length - size;
    const target = this.highlightMessageId() ?? this.alvoDaBusca();
    if (target) {
      const index = all.findIndex((m) => m.id === target);
      if (index >= 0 && index < start) start = Math.max(0, index - 20);
    }
    return all.slice(start);
  });

  /** Há mensagens JÁ carregadas que a janela está escondendo. */
  protected readonly hasHiddenOlder = computed(
    () => this.visibleMessages().length < this.messages().length,
  );

  /**
   * "Anteriores" faz uma coisa de cada vez: primeiro revela o que já está
   * na memória, e só quando não há mais nada local é que pede ao host.
   * Ancorar a rolagem é obrigatório — sem isso, crescer a lista empurra o
   * conteúdo e a tela salta debaixo de quem está lendo.
   */
  protected showOlder(conversationId: string): void {
    if (!this.hasHiddenOlder()) {
      this.loadOlder.emit(conversationId);
      return;
    }
    const el = this.scroll()?.nativeElement;
    const distanciaDoFim = el ? el.scrollHeight - el.scrollTop : 0;
    this.windowSize.update((size) => size + MESSAGE_WINDOW);
    if (!el) return;
    // DEPOIS da renderização, não num microtask: no microtask as linhas novas
    // ainda não existem, `scrollHeight` seria o antigo e a âncora saltaria a
    // altura do bloco inteiro.
    afterNextRender(
      () => {
        el.scrollTop = el.scrollHeight - distanciaDoFim;
      },
      { injector: this.injector },
    );
  }

  protected readonly title = computed(() => {
    const conv = this.conversation();
    if (!conv) return '';
    return conv.title ?? this.other(conv)?.name ?? 'Conversa';
  });

  /** Renomear/arquivar exigem gestão: owner/admin, fora de DM, sessão ativa. */
  protected readonly canManage = computed(() => {
    const conv = this.conversation();
    if (!conv || conv.kind === 'dm' || this.state().readOnly) return false;
    const role = conv.participants.find((p) => p.id === this.me())?.role;
    return role === 'owner' || role === 'admin';
  });

  protected readonly subtitle = computed(() => {
    const flash = this.flash();
    if (flash) return flash;
    const typing = this.typingName();
    if (typing) return this.labels.typing(typing);
    const conv = this.conversation();
    if (!conv) return '';
    if (conv.kind === 'dm') {
      const presence = this.other(conv)?.presence;
      return presence === 'online' ? this.labels.online : presence === 'away' ? this.labels.away : '';
    }
    const count = conv.participants.length;
    return conv.broadcast ? this.labels.broadcastSubtitle(count) : this.labels.participants(count);
  });

  protected readonly headerInitials = computed(() => initials(this.title()));

  /** Aviso no lugar do composer quando o motor recusaria o envio. */
  protected readonly readOnlyNotice = computed(() => {
    const conv = this.conversation();
    if (!conv) return null;
    if (this.state().readOnly) return this.labels.readOnlyNotice;
    if (conv.archived) return this.labels.archivedNotice;
    if (conv.broadcast) {
      const role = conv.participants.find((p) => p.id === this.me())?.role;
      if (role !== 'owner' && role !== 'admin') {
        return this.labels.broadcastNotice;
      }
    }
    return null;
  });

  /** Reagir continua PERMITIDO em broadcast (o core só bloqueia o envio);
   * sessão somente-leitura ou conversa arquivada escondem todas as ações. */
  protected readonly actionsHidden = computed(
    () => this.state().readOnly || !!this.conversation()?.archived,
  );

  protected readonly replyAuthorName = computed(() => {
    const reply = this.replyTo();
    return reply ? (this.authorOf(reply.authorId)?.name ?? null) : null;
  });

  /** Roster mencionável: participantes da conversa, menos o próprio usuário. */
  protected readonly mentionCandidates = computed(
    () => this.conversation()?.participants.filter((p) => p.id !== this.me()) ?? [],
  );

  /** Destinos de encaminhamento: outras conversas onde dá para enviar. */
  protected readonly forwardTargets = computed(() => {
    const me = this.me();
    return this.state().conversations.filter((c) => {
      if (c.id === this.conversationId() || c.archived) return false;
      if (!c.broadcast) return true;
      const role = c.participants.find((p) => p.id === me)?.role;
      return role === 'owner' || role === 'admin';
    });
  });

  /** Todos os anexos da janela carregada (vista de arquivos). */
  protected readonly galleryAttachments = computed(() =>
    this.messages()
      .filter((m) => !m.deletedAt)
      .flatMap((m) => m.attachments ?? []),
  );

  constructor() {
    // troca de conversa: limpa contexto do composer e re-gruda no fim
    effect(() => {
      this.conversationId();
      this.replyTo.set(null);
      this.editing.set(null);
      this.typingName.set(null);
      this.pending.set([]);
      this.forwarding.set(null);
      this.galleryOpen.set(false);
      this.menuOpen.set(false);
      this.menuPos.set(null);
      this.menuAnchor = null;
      this.renaming.set(false);
      this.searchOpen.set(false);
      this.summary.set(null);
      this.flash.set(null);
      this.pinned = true;
    });

    // destaque vindo de fora (aviso do topbar, resultado de busca):
    // volta para as mensagens, rola até ela e pisca por ~2,5s
    effect(() => {
      const id = this.highlightMessageId();
      if (!id) return;
      if (!this.messages().some((m) => m.id === id)) return; // fora da janela
      untracked(() => {
        this.galleryOpen.set(false);
        this.searchOpen.set(false);
        this.highlighted.set(id);
      });
      this.pinned = false; // não puxar de volta para o fim
      queueMicrotask(() => {
        const row = this.scroll()?.nativeElement.querySelector(
          `[data-message-id="${id.replace(/"/g, '\\"')}"]`,
        );
        // jsdom não implementa scrollIntoView — chamada opcional
        (row as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
      });
      if (this.highlightTimer) clearTimeout(this.highlightTimer);
      this.highlightTimer = setTimeout(() => this.highlighted.set(null), 2500);
    });

    // foco no campo de renomear assim que ele renderiza
    effect(() => {
      if (this.renaming()) {
        queueMicrotask(() => this.renameBox()?.nativeElement.focus());
      }
    });

    // "fulano está digitando…" — efêmero via after:remote, expira em 4s
    effect((onCleanup) => {
      const engine = this.engine();
      const conversationId = this.conversationId();
      const off = engine.on('after:remote', (event) => {
        // a mensagem chegou: o "digitando…" dá lugar a ela imediatamente
        if (event.type === 'message' && event.message.conversationId === conversationId) {
          this.typingName.set(null);
          return;
        }
        if (
          event.type !== 'typing' ||
          event.conversationId !== conversationId ||
          event.participantId === untracked(this.me)
        ) {
          return;
        }
        const name = this.authorOf(event.participantId)?.name ?? 'Alguém';
        this.typingName.set(name);
        if (this.typingTimer) clearTimeout(this.typingTimer);
        this.typingTimer = setTimeout(() => this.typingName.set(null), 4000);
      });
      onCleanup(() => {
        off();
        if (this.typingTimer) clearTimeout(this.typingTimer);
      });
    });

    // conversa aberta consome as não-lidas
    effect(() => {
      const conv = this.conversation();
      this.messages();
      if (conv?.unreadCount) {
        untracked(() => this.engine().execute({ type: 'markRead', conversationId: conv.id }));
      }
    });

    // rolagem grudada no fim enquanto o usuário não sobe no histórico
    // (guarda: jsdom dos testes não implementa scrollTo)
    effect(() => {
      this.messages();
      const el = this.scroll()?.nativeElement;
      if (el && this.pinned && typeof el.scrollTo === 'function') {
        queueMicrotask(() => el.scrollTo({ top: el.scrollHeight }));
      }
    });
  }

  protected authorOf(authorId: string): ChatParticipant | undefined {
    return this.conversation()?.participants.find((p) => p.id === authorId);
  }

  protected quotedFor(message: ChatMessage): QuotedPreview | null {
    if (!message.replyToId) return null;
    const quoted = this.messages().find((m) => m.id === message.replyToId);
    if (!quoted) return null;
    return {
      ...(this.authorOf(quoted.authorId)?.name
        ? { author: this.authorOf(quoted.authorId)?.name }
        : {}),
      text: quoted.deletedAt ? 'Mensagem apagada' : (quoted.text ?? ''),
    };
  }

  protected onScroll(): void {
    const el = this.scroll()?.nativeElement;
    if (!el) return;
    /*
     * Menu fixo + conteúdo rolando = menu órfão, longe da mensagem dele.
     * Mas comparando a POSIÇÃO, não só recebendo o evento: clicar numa
     * mensagem parcialmente visível faz o navegador rolar para revelá-la,
     * e esse evento chega DEPOIS do clique — o menu nascia e morria no
     * mesmo gesto. Com a comparação, essa rolagem (que já terminou antes
     * de o menu abrir) não conta, e a do usuário conta.
     */
    if (this.msgMenu() && Math.abs(el.scrollTop - this.msgMenuScrollTop) > 4) {
      this.closeMsgMenu();
    }
    this.pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  }

  protected startReply(message: ChatMessage): void {
    this.editing.set(null);
    this.replyTo.set(message);
    this.closeMsgMenu();
  }

  protected startEdit(message: ChatMessage): void {
    this.replyTo.set(null);
    this.editing.set(message);
    this.closeMsgMenu();
  }

  /**
   * RASCUNHO por conversa. Map comum, não signal, de propósito: se o texto
   * digitado voltasse pelo input a cada tecla, o efeito do composer
   * reescreveria o campo e o cursor pularia. Assim `draft` só muda quando a
   * CONVERSA muda, que é exatamente quando há o que restaurar.
   */
  private readonly drafts = new Map<string, string>();

  protected readonly draft = computed(() => ({
    key: this.conversationId(),
    text: this.drafts.get(this.conversationId()) ?? '',
  }));

  protected saveDraft(text: string): void {
    if (text) this.drafts.set(this.conversationId(), text);
    else this.drafts.delete(this.conversationId());
  }

  /**
   * Rótulo do dia quando a mensagem `index` abre um dia novo (ou é a
   * primeira). Sem isto uma conversa longa vira parede de horários sem
   * âncora — "17:35" não diz de que dia.
   */
  protected daySeparator(index: number): string | null {
    const messages = this.visibleMessages();
    const current = messages[index]?.createdAt;
    if (!current) return null;
    const previous = index > 0 ? messages[index - 1]?.createdAt : null;
    if (previous && sameDay(previous, current)) return null;
    return this.dayLabel(current);
  }

  private dayLabel(iso: string): string {
    const date = new Date(iso);
    const today = new Date();
    if (sameDay(date.toISOString(), today.toISOString())) return this.labels.today;
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (sameDay(date.toISOString(), yesterday.toISOString())) return this.labels.yesterday;
    return new Intl.DateTimeFormat(this.locale(), {
      day: '2-digit',
      month: 'long',
      year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
    }).format(date);
  }

  // -- visualizador de imagem -----------------------------------------------

  /** Imagem aberta no visualizador (null = fechado). */
  protected readonly viewing = signal<ChatAttachment | null>(null);
  protected readonly viewerError = signal(false);
  private readonly viewerFocus = viewChild<ElementRef<HTMLElement>>('viewer');

  /** Só as IMAGENS da conversa, na ordem em que aparecem — é entre elas
   * que as setas navegam (documento no meio quebraria a sequência). */
  protected readonly viewerImages = computed(() =>
    this.galleryAttachments().filter((att) => att.kind === 'image' && !!att.url),
  );

  protected readonly viewerIndex = computed(() => {
    const atual = this.viewing();
    if (!atual) return -1;
    return this.viewerImages().findIndex((att) => att.id === atual.id);
  });

  protected openViewer(attachment: ChatAttachment): void {
    this.viewerError.set(false);
    this.viewing.set(attachment);
    // o diálogo precisa do foco para receber Esc e as setas
    afterNextRender(() => this.viewerFocus()?.nativeElement.focus({ preventScroll: true }), {
      injector: this.injector,
    });
  }

  protected closeViewer(): void {
    this.viewing.set(null);
    this.viewerError.set(false);
  }

  /** Anda na lista de imagens; nas pontas simplesmente não faz nada
   * (circular faria a pessoa achar que voltou ao começo sem perceber). */
  protected stepViewer(delta: 1 | -1): void {
    const images = this.viewerImages();
    const next = this.viewerIndex() + delta;
    if (next < 0 || next >= images.length) return;
    this.viewerError.set(false);
    this.viewing.set(images[next]);
  }

  /**
   * Baixar a imagem.
   *
   * O atributo `download` de um `<a>` é IGNORADO em URL de outra origem —
   * o navegador navega em vez de baixar, e o usuário perde a conversa de
   * vista. Por isso busca-se o conteúdo e baixa-se um blob local, que
   * funciona para qualquer extensão. Se o servidor de arquivos não
   * liberar CORS, o fetch falha: aí abre em aba nova (não trava a tela) e
   * o aviso explica.
   */
  protected async downloadImage(attachment: ChatAttachment): Promise<void> {
    if (!attachment.url || typeof document === 'undefined') return;
    this.viewerError.set(false);
    try {
      const response = await fetch(attachment.url);
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attachment.name || 'imagem';
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      this.viewerError.set(true);
      window.open(attachment.url, '_blank', 'noopener');
    }
  }

  /** Reações de um clique no topo do menu (as mesmas da referência). */
  protected readonly quickReactions = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

  /** Menu aberto: id da mensagem (um por vez) — null = nenhum. */
  protected readonly msgMenu = signal<string | null>(null);
  /** Apagar pede confirmação DENTRO do menu: é irreversível para os outros. */
  protected readonly confirmingDelete = signal(false);

  /** Onde o menu foi parar na JANELA (null = ainda não medido: fica oculto). */
  protected readonly msgMenuPos = signal<{ top: number; left: number } | null>(null);
  private readonly msgMenuEl = viewChild<ElementRef<HTMLElement>>('msgMenuEl');
  private msgMenuAnchor: HTMLElement | null = null;
  /** Posição da rolagem quando o menu abriu (ver `onScroll`). */
  private msgMenuScrollTop = 0;

  protected toggleMsgMenu(messageId: string, anchor: HTMLElement): void {
    const open = this.msgMenu() === messageId;
    this.confirmingDelete.set(false);
    this.msgMenuPos.set(null);
    this.msgMenuAnchor = open ? null : anchor;
    this.msgMenuScrollTop = this.scroll()?.nativeElement.scrollTop ?? 0;
    this.msgMenu.set(open ? null : messageId);
    if (!open) this.positionMsgMenu();
  }

  protected closeMsgMenu(): void {
    const anchor = this.msgMenuAnchor;
    this.msgMenu.set(null);
    this.confirmingDelete.set(false);
    this.msgMenuPos.set(null);
    this.msgMenuAnchor = null;
    // devolve o foco a quem abriu (senão ele volta para o começo da
    // página) — sem rolar, pelo mesmo motivo da abertura
    anchor?.focus({ preventScroll: true });
  }

  /**
   * Confirmar apagar troca o conteúdo (e a altura), então remede — mas
   * SEM zerar a posição antes: zerar deixava o menu invisível até a nova
   * medida chegar, o que piscava para o usuário e deixava o E2E instável
   * (dois de 37 falhando de vez em quando). A posição antiga vale por um
   * quadro; a nova chega logo em seguida.
   */
  protected askDelete(): void {
    this.confirmingDelete.set(true);
    this.positionMsgMenu();
  }

  protected cancelDelete(): void {
    this.confirmingDelete.set(false);
    this.positionMsgMenu();
  }

  /**
   * Coloca o menu onde ele CABE.
   *
   * Abre abaixo da seta, alinhado pela direita dela. Se não couber
   * embaixo, vira para cima; se não couber de lado, encosta na margem.
   * Nunca sai da janela.
   *
   * O deslocamento (`rect.top` com `top: 0` aplicado) existe porque um
   * ancestral com `transform` — o painel É um `cdkDrag` no workspace —
   * vira bloco de contenção e faz `fixed` deixar de ser relativo à
   * janela. Medir onde o zero caiu e descontar resolve nos dois casos.
   */
  private positionMsgMenu(): void {
    this.posicionarFlutuante(
      () => this.msgMenuEl()?.nativeElement,
      () => this.msgMenuAnchor,
      (pos) => this.msgMenuPos.set(pos),
    );
  }

  /**
   * Coloca um popup onde ele CABE, e devolve o foco a ele.
   *
   * Abre abaixo da âncora, alinhado pela direita dela. Não cabendo
   * embaixo, vira para cima; não cabendo de lado, encosta na margem; e no
   * fim trava nos dois eixos, porque a âncora pode estar fora da área
   * visível (mensagem rolada para fora puxava o menu para y negativo).
   *
   * O desconto de `zero` existe porque um ancestral com transform — o
   * painel É um cdkDrag no workspace — vira bloco de contenção e faz o
   * position fixed deixar de ser relativo à janela. Medir onde o zero caiu
   * e descontar acerta nos dois casos.
   */
  private posicionarFlutuante(
    lerMenu: () => HTMLElement | undefined,
    lerAncora: () => HTMLElement | null,
    aplicar: (pos: { top: number; left: number }) => void,
  ): void {
    afterNextRender(
      () => {
        const menu = lerMenu();
        const anchor = lerAncora();
        if (!menu || !anchor) return;

        const zero = menu.getBoundingClientRect();
        const alvo = anchor.getBoundingClientRect();
        const margem = 8;
        const { innerWidth: largura, innerHeight: altura } = window;

        let top = alvo.bottom + 4;
        if (top + zero.height > altura - margem) {
          const acima = alvo.top - zero.height - 4;
          top = acima >= margem ? acima : altura - zero.height - margem;
        }
        // Trava defensiva: com a janela mais baixa que ~2x o menu, ele não cabe
        // nem embaixo nem em cima; sem isto nasceria fora da tela. Ramo sem
        // cobertura nos testes E2E.
        top = Math.min(Math.max(top, margem), Math.max(margem, altura - zero.height - margem));

        let left = alvo.right - zero.width;
        if (left + zero.width > largura - margem) left = largura - zero.width - margem;
        if (left < margem) left = margem;

        aplicar({ top: top - zero.top, left: left - zero.left });

        // foco em OUTRO ciclo: aqui o popup ainda está com visibility
        // hidden, e elemento invisível não recebe foco — a chamada seria
        // ignorada em silêncio (e o Esc não fecharia nada).
        // preventScroll é obrigatório: focar um elemento faz o navegador
        // rolar o contêiner para revelá-lo, e o nosso onScroll fecha o
        // menu — ele nascia e morria no mesmo gesto.
        afterNextRender(() => menu.focus({ preventScroll: true }), { injector: this.injector });
      },
      { injector: this.injector },
    );
  }

  // -- menu ⋮ da conversa: mesmo tratamento (era recortado em 144 px numa
  // janela baixa, com o painel perto do fim da área de rolagem)
  protected readonly menuPos = signal<{ top: number; left: number } | null>(null);
  private readonly menuEl = viewChild<ElementRef<HTMLElement>>('menuEl');
  private menuAnchor: HTMLElement | null = null;

  protected toggleMenu(anchor: HTMLElement): void {
    const open = this.menuOpen();
    this.menuPos.set(null);
    this.menuAnchor = open ? null : anchor;
    this.menuOpen.set(!open);
    if (!open) {
      this.posicionarFlutuante(
        () => this.menuEl()?.nativeElement,
        () => this.menuAnchor,
        (pos) => this.menuPos.set(pos),
      );
    }
  }

  protected closeMenu(): void {
    const anchor = this.menuAnchor;
    this.menuOpen.set(false);
    this.menuPos.set(null);
    this.menuAnchor = null;
    anchor?.focus({ preventScroll: true });
  }

  protected reactWith(message: ChatMessage, emoji: string): void {
    this.engine().execute({
      type: 'react',
      conversationId: message.conversationId,
      messageId: message.id,
      emoji,
    });
    this.closeMsgMenu();
  }

  protected startForward(message: ChatMessage): void {
    this.forwarding.set(message);
    this.closeMsgMenu();
  }

  /**
   * `navigator.clipboard` exige contexto seguro (https ou localhost). Sem
   * ele o item SOME do menu, em vez de falhar calado ao ser clicado —
   * mesma regra das capabilities do adapter.
   */
  protected readonly canCopy =
    typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function';

  protected copy(message: ChatMessage): void {
    void navigator.clipboard.writeText(message.text ?? '').catch(() => undefined);
    this.closeMsgMenu();
  }

  protected remove(message: ChatMessage): void {
    this.engine().execute({
      type: 'delete',
      conversationId: message.conversationId,
      messageId: message.id,
    });
    this.closeMsgMenu();
  }

  /** Fixar no topo (preferência pessoal; o core aplica o limite). */
  protected toggleMute(): void {
    const conversation = this.conversation();
    if (!conversation) return;
    this.engine().execute({
      type: 'muteConversation',
      conversationId: conversation.id,
      muted: !conversation.muted,
    });
    this.closeMenu();
  }

  protected togglePin(): void {
    const conv = this.conversation();
    if (!conv) return;
    const result = this.engine().execute({
      type: 'pinConversation',
      conversationId: conv.id,
      pinned: !conv.pinned,
    });
    if (!result.ok && result.error === 'pin-limit') {
      this.showFlash(this.labels.pinLimitReached);
    }
  }

  /** Resumo via capability do host (gateway LLM) sobre a janela carregada. */
  protected async runSummarize(): Promise<void> {
    const summarize = this.summarize();
    if (!summarize || this.summarizing()) return;
    this.summarizing.set(true);
    this.summary.set(null);
    try {
      this.summary.set(await summarize(this.conversationId(), this.messages()));
    } catch {
      this.showFlash(this.labels.summaryFailed);
    } finally {
      this.summarizing.set(false);
    }
  }

  /**
   * Pede a transcrição ao host. Clicar de novo enquanto roda não dispara
   * duas vezes — transcrever custa (é um modelo de fala do outro lado).
   */
  protected async runTranscribe(attachment: ChatAttachment): Promise<void> {
    const transcrever = this.transcribeAudio();
    if (!transcrever || this.transcripts()[attachment.id]?.status === 'loading') return;
    this.marcarTranscricao(attachment.id, { status: 'loading' });
    try {
      const texto = (await transcrever(attachment)).trim();
      // texto vazio é falha do ponto de vista de quem pediu: sem isto a
      // bolha mostraria um espaço em branco e pareceria quebrada
      this.marcarTranscricao(
        attachment.id,
        texto ? { status: 'ready', text: texto } : { status: 'failed' },
      );
    } catch {
      this.marcarTranscricao(attachment.id, { status: 'failed' });
    }
  }

  private marcarTranscricao(id: string, estado: ChatTranscript): void {
    this.transcripts.update((atual) => ({ ...atual, [id]: estado }));
  }

  protected toggleSearch(): void {
    const next = !this.searchOpen();
    this.searchOpen.set(next);
    if (next) this.galleryOpen.set(false);
  }

  /** Resultado escolhido dentro da conversa: fecha a busca e destaca. */
  protected onSearchHit(message: ChatMessage): void {
    this.searchOpen.set(false);
    if (!this.messages().some((m) => m.id === message.id)) return;
    // ESTICA a janela até a mensagem: com a busca local achando coisa
    // antiga (já carregada, mas fora dos 200 do DOM), destacar sem isto
    // não faz nada — o elemento não existe. O alvo NÃO é o `highlighted`,
    // que se apaga em 2,5s e faria a janela encolher debaixo de quem lê.
    this.alvoDaBusca.set(message.id);
    this.highlighted.set(message.id);
    this.pinned = false;
    queueMicrotask(() => {
      const row = this.scroll()?.nativeElement.querySelector(
        `[data-message-id="${message.id.replace(/"/g, '\\"')}"]`,
      );
      (row as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
    });
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.highlightTimer = setTimeout(() => this.highlighted.set(null), 2500);
  }

  protected startRename(): void {
    this.closeMenu();
    this.renaming.set(true);
  }

  protected confirmRename(title: string): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    const conv = this.conversation();
    if (!conv || !title.trim() || title.trim() === conv.title) return;
    const result = this.engine().execute({
      type: 'renameConversation',
      conversationId: conv.id,
      title,
    });
    if (!result.ok) this.showFlash(this.labels.renameFailed);
  }

  // -- participantes ----------------------------------------------------
  //
  // A política é do CORE e está reproduzida aqui só para não oferecer botão
  // que vai falhar: owner/admin gerem; papel só o owner muda e nunca o
  // próprio; owner não é removido nem sai sem transferir a posse antes.

  protected openParticipants(): void {
    this.closeMenu();
    this.galleryOpen.set(false);
    this.searchOpen.set(false);
    this.participantsOpen.set(!this.participantsOpen());
  }

  protected initialsOf(participant: ChatParticipant): string {
    return initials(participant.name);
  }

  protected roleLabel(participant: ChatParticipant): string {
    if (participant.role === 'owner') return this.labels.roleOwner;
    if (participant.role === 'admin') return this.labels.roleAdmin;
    return this.labels.roleMember;
  }

  /** Só o dono muda papel, e nunca o próprio (`cannot-change-own-role`). */
  protected canSetRole(participant: ChatParticipant): boolean {
    return this.myRole() === 'owner' && participant.id !== this.me();
  }

  /** Gestor remove os outros; o dono é intocável (`cannot-remove-owner`). */
  protected canRemove(participant: ChatParticipant): boolean {
    return (
      this.canManage() && participant.id !== this.me() && participant.role !== 'owner'
    );
  }

  /**
   * Sair só aparece para quem PODE sair: em canal/thread, e não sendo o
   * dono — o core recusa (`owner-cannot-leave`) enquanto ele não transferir
   * a posse, e item de menu que sempre falha é pior que item ausente.
   */
  protected readonly canLeave = computed(() => {
    const conv = this.conversation();
    if (!conv || conv.kind === 'dm' || this.state().readOnly) return false;
    const eu = conv.participants.find((p) => p.id === this.me());
    return !!eu && eu.role !== 'owner';
  });

  protected changeRole(participant: ChatParticipant, role: string): void {
    const conv = this.conversation();
    if (!conv) return;
    const result = this.engine().execute({
      type: 'setParticipantRole',
      conversationId: conv.id,
      participantId: participant.id,
      role: role as ChatParticipant['role'] & string,
    });
    if (!result.ok) this.showFlash(this.labels.participantActionFailed);
  }

  protected removeParticipant(participant: ChatParticipant): void {
    const conv = this.conversation();
    if (!conv) return;
    const result = this.engine().execute({
      type: 'removeParticipant',
      conversationId: conv.id,
      participantId: participant.id,
    });
    if (!result.ok) this.showFlash(this.labels.participantActionFailed);
  }

  protected leave(): void {
    this.closeMenu();
    const conv = this.conversation();
    if (!conv) return;
    const result = this.engine().execute({
      type: 'removeParticipant',
      conversationId: conv.id,
      participantId: this.me(),
    });
    if (!result.ok) {
      this.showFlash(this.labels.participantActionFailed);
      return;
    }
    this.participantsOpen.set(false);
    this.left.emit(conv.id);
  }

  private readonly myRole = computed(
    () => this.conversation()?.participants.find((p) => p.id === this.me())?.role,
  );

  protected toggleArchive(): void {
    this.closeMenu();
    const conv = this.conversation();
    if (!conv) return;
    this.engine().execute({
      type: 'archiveConversation',
      conversationId: conv.id,
      archived: !conv.archived,
    });
  }

  /**
   * Exporta o histórico e entrega o arquivo ao usuário.
   * O conteúdo vem do back-end; aqui só se faz o download.
   */
  protected async runExport(format: 'json' | 'md'): Promise<void> {
    this.closeMenu();
    const conv = this.conversation();
    const exportFn = this.exportConversation();
    if (!conv || !exportFn) return;

    this.showFlash(this.labels.exporting);
    try {
      const file = await exportFn(conv.id, format);
      download(file);
      this.showFlash(this.labels.exportReady(file.filename));
    } catch {
      this.showFlash(this.labels.exportFailed);
    }
  }

  private showFlash(text: string): void {
    this.flash.set(text);
    if (this.flashTimer) clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.flash.set(null), 3000);
  }

  protected resend(message: ChatMessage): void {
    this.engine().execute({
      type: 'resend',
      conversationId: message.conversationId,
      messageId: message.id,
    });
    this.closeMsgMenu();
  }

  /** Repassa o typing do composer ao host no máximo a cada 2,5s. */
  protected onTyped(): void {
    const now = Date.now();
    if (now - this.lastTypingSent < 2500) return;
    this.lastTypingSent = now;
    this.typing.emit(this.conversationId());
  }

  protected onSubmit(text: string): void {
    const conversationId = this.conversationId();
    const editing = this.editing();
    if (editing) {
      this.engine().execute({ type: 'edit', conversationId, messageId: editing.id, text });
      this.editing.set(null);
      return;
    }
    const replyTo = this.replyTo();
    const attachments = this.pending();
    // menções: @Nome presentes no texto viram ids (roster da conversa)
    const mentions = this.mentionCandidates()
      .filter((p) => text.includes(`@${p.name}`))
      .map((p) => p.id);
    const result = this.engine().execute({
      type: 'send',
      conversationId,
      text,
      ...(attachments.length ? { attachments } : {}),
      ...(mentions.length ? { mentions } : {}),
      ...(replyTo ? { replyToId: replyTo.id } : {}),
    });
    if (result.ok) this.pending.set([]);
    this.replyTo.set(null);
    this.pinned = true;
  }

  /** Upload imediato ao escolher (docs/backend-contract.md) — o chip aparece pronto. */
  /**
   * Aviso da falha, com o motivo do SERVIDOR quando ele mandou um.
   *
   * Só o campo `reason` é exibido — nunca `error.message`, que carrega
   * texto técnico ("HTTP 400", "Failed to fetch") e não ajuda ninguém. O
   * contrato é do docs/backend-contract.md: corpo `{ error }` com mensagem para o
   * usuário, que o `RestChatAdapter` (ou o adapter do host) repassa.
   */
  private motivoDaFalha(nome: string, erro: unknown): string {
    const reason = (erro as { reason?: unknown } | null)?.reason;
    const aviso = this.labels.attachmentFailed(nome);
    return typeof reason === 'string' && reason ? `${aviso} ${reason}` : aviso;
  }

  /**
   * Áudio gravado: sobe e ENVIA na hora, sozinho.
   *
   * Diferente do anexo, que vira chip e pode seguir com texto. É a regra
   * do produto — texto OU áudio, um de cada vez: mensagem de voz com
   * legenda não é o modelo que as pessoas conhecem, e o composer já
   * esconde o 🎤 quando há texto.
   */
  protected onRecorded(file: File): void {
    const upload = this.upload();
    if (!upload) return;
    const limite = this.maxAttachmentBytes();
    if (limite > 0 && file.size > limite) {
      this.showFlash(this.labels.attachmentTooLarge(file.name, formatBytes(limite)));
      return;
    }
    void upload(file)
      .then((attachment) =>
        this.engine().execute({
          type: 'send',
          conversationId: this.conversationId(),
          text: '',
          attachments: [attachment],
        }),
      )
      .catch((erro: unknown) => this.showFlash(this.motivoDaFalha(file.name, erro)));
  }

  protected onFiles(files: File[]): void {
    const upload = this.upload();
    if (!upload) return;
    const limite = this.maxAttachmentBytes();
    for (const file of files) {
      // barra ANTES de subir: sem isto a pessoa escolhe um arquivo grande,
      // espera o upload inteiro e só então o servidor recusa
      if (limite > 0 && file.size > limite) {
        this.showFlash(this.labels.attachmentTooLarge(file.name, formatBytes(limite)));
        continue;
      }
      void upload(file)
        .then((attachment) => this.pending.update((list) => [...list, attachment]))
        // falha de upload era silenciosa: o chip não aparecia e o usuário
        // ficava sem saber se o arquivo tinha ido ou não
        .catch((erro: unknown) => this.showFlash(this.motivoDaFalha(file.name, erro)));
    }
  }

  protected removePending(id: string): void {
    this.pending.update((list) => list.filter((att) => att.id !== id));
  }

  protected targetTitle(target: Conversation): string {
    return (
      target.title ??
      target.participants.find((p) => p.id !== this.me())?.name ??
      'Conversa'
    );
  }

  protected confirmForward(targetId: string): void {
    const source = this.forwarding();
    if (!source || !targetId) return;
    const result = this.engine().execute({
      type: 'send',
      conversationId: targetId,
      ...(source.text ? { text: source.text } : {}),
      ...(source.attachments?.length ? { attachments: source.attachments } : {}),
      forwarded: true,
    });
    if (result.ok) this.forwarding.set(null);
  }

  protected mentionNamesFor(message: ChatMessage): string[] {
    if (!message.mentions?.length) return [];
    const roster = this.conversation()?.participants ?? [];
    return message.mentions
      .map((id) => roster.find((p) => p.id === id)?.name)
      .filter((name): name is string => !!name);
  }

  private other(conversation: Conversation): ChatParticipant | undefined {
    return conversation.participants.find((p) => p.id !== this.me());
  }
}

/** Arquivo de exportação entregue pelo back-end. */
export interface ChatExportFile {
  filename: string;
  mimeType: string;
  content: string;
}

/**
 * Entrega o arquivo ao usuário. Sem DOM (SSR/testes) simplesmente não faz
 * nada — a lib nunca assume browser.
 */
function download(file: ChatExportFile): void {
  if (typeof document === 'undefined' || typeof URL?.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(new Blob([file.content], { type: file.mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
