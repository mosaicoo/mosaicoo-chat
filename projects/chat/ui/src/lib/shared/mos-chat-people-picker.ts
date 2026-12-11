import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { ChatParticipant } from '@mosaicoo/chat/core';

import { MchIcon } from './mch-icon';
import { MCH_LABELS } from './labels';
import { ChatUserDirectoryFn } from './user-directory';

/**
 * `dm` cria conversa direta, `group` acumula gente até confirmar, `add`
 * põe alguém numa conversa que já existe.
 */
export type PeoplePickerMode = 'dm' | 'group' | 'add';

/**
 * SELETOR DE PESSOAS — busca no diretório do tenant e devolve quem foi
 * escolhido. Não conhece o motor: quem executa o comando é quem abriu.
 * Usado pela tela (criar conversa/grupo) e pelo painel (adicionar
 * participante), com o mesmo comportamento nos dois.
 */
@Component({
  selector: 'mos-chat-people-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  template: `
    <!-- Clicking the backdrop is a pointer shortcut; Escape closes the dialog for keyboard users. -->
    <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
    <div class="mch-overlay" (click)="closed.emit()">
      <section
        class="mch-picker"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="title()"
        (click)="$event.stopPropagation()"
        (keydown.escape)="closed.emit()"
      >
        <header class="mch-picker-head">
          <strong>{{ title() }}</strong>
          <button type="button" [title]="labels.close" (click)="closed.emit()">
            <mch-icon name="close" [size]="13" />
          </button>
        </header>

        @if (mode() === 'group') {
          <input
            class="mch-field"
            type="text"
            [value]="groupName()"
            [placeholder]="labels.groupNamePlaceholder"
            (input)="groupName.set($any($event.target).value)"
          />
        }

        <input
          class="mch-field"
          type="search"
          [value]="query()"
          [placeholder]="labels.searchPeoplePlaceholder"
          (input)="onQuery($any($event.target).value)"
        />

        @if (chosen().length) {
          <ul class="mch-chosen">
            @for (person of chosen(); track person.id) {
              <li>
                {{ person.name }}
                <button type="button" [title]="labels.remove" (click)="unchoose(person.id)">
                  <mch-icon name="close" [size]="11" />
                </button>
              </li>
            }
          </ul>
        }

        <div class="mch-results">
          @if (searching()) {
            <p class="mch-hint">{{ labels.searching }}</p>
          } @else if (failed()) {
            <p class="mch-hint mch-error">{{ labels.peopleSearchFailed }}</p>
          } @else if (!results().length) {
            <p class="mch-hint">{{ labels.noPeople }}</p>
          } @else {
            @for (person of results(); track person.id) {
              <button type="button" class="mch-pick-person" (click)="choose(person)">
                {{ person.name }}
              </button>
            }
          }
        </div>

        @if (mode() === 'group') {
          <footer class="mch-picker-foot">
            <button
              type="button"
              class="mch-picker-confirm"
              [disabled]="!chosen().length"
              (click)="confirmGroup()"
            >
              {{ labels.create }}
            </button>
          </footer>
        }
      </section>
    </div>
  `,
  styles: `
    :host {
      display: contents;
    }

    /*
     * FIXED, não absolute: o painel pode estar dentro de um pane do
     * workspace (com overflow e transform do arrasto), e um overlay
     * absoluto ficaria preso ali dentro, cortado.
     */
    .mch-overlay {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.35);
      z-index: 20;
    }

    .mch-picker {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: min(360px, 92%);
      max-height: 80%;
      padding: 14px;
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.25);
    }

    .mch-picker-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .mch-picker-head strong {
      font-size: var(--type-title-md-size, 1rem);
      font-weight: var(--type-title-md-weight, 500);
    }

    .mch-picker-head button {
      border: none;
      background: transparent;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      cursor: pointer;
    }

    /*
     * Some com o "x" NATIVO do input[type=search]: o componente já tem o seu
     * jeito de limpar, e os dois juntos dariam dois "cancelar" na mesma caixa.
     */
    input[type='search']::-webkit-search-cancel-button,
    input[type='search']::-webkit-search-decoration {
      appearance: none;
      -webkit-appearance: none;
    }

    .mch-field {
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 0.9em;
      padding: 6px 8px;
    }

    .mch-field:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-chosen {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .mch-chosen li {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.8em;
      padding: 2px 4px 2px 8px;
      border-radius: 999px;
      background: color-mix(in srgb, currentColor 10%, transparent);
    }

    .mch-chosen button {
      display: inline-flex;
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
    }

    .mch-results {
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: auto;
    }

    .mch-pick-person {
      border: none;
      background: transparent;
      color: inherit;
      font: inherit;
      font-size: 0.9em;
      text-align: start;
      padding: 6px 8px;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      cursor: pointer;
    }

    .mch-pick-person:hover {
      background: var(--mch-hover, rgba(0, 0, 0, 0.06));
    }

    .mch-hint {
      margin: 6px 0;
      font-size: 0.85em;
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-error {
      color: var(--mch-danger, #b3261e);
    }

    .mch-picker-foot {
      display: flex;
      justify-content: flex-end;
    }

    /* botão tonal de confirmação */
    .mch-picker-confirm {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 14px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: var(--mch-accent-soft, color-mix(in srgb, var(--brand-primary, #5e35b1) 14%, transparent));
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
      font: inherit;
      font-size: 0.9em;
      font-weight: 500;
      cursor: pointer;
    }

    .mch-picker-confirm:disabled {
      opacity: 0.5;
      cursor: default;
    }
  `,
})
export class MosChatPeoplePicker implements OnInit {
  protected readonly labels = inject(MCH_LABELS);

  readonly listUsers = input.required<ChatUserDirectoryFn>();
  readonly mode = input.required<PeoplePickerMode>();
  /** Título do diálogo — quem abre sabe o que está fazendo, não nós. */
  readonly title = input('');
  /**
   * Ids que NÃO devem ser oferecidos: o próprio usuário e quem já está na
   * conversa (o core recusaria a adição e o clique não faria nada).
   */
  readonly exclude = input<readonly string[]>([]);

  /** Escolha resolvida na hora (`dm` e `add`). */
  readonly picked = output<ChatParticipant>();
  /** Grupo confirmado: nome + escolhidos. */
  readonly createdGroup = output<{ name: string; people: readonly ChatParticipant[] }>();
  readonly closed = output<void>();

  protected readonly query = signal('');
  protected readonly results = signal<readonly ChatParticipant[]>([]);
  protected readonly chosen = signal<readonly ChatParticipant[]>([]);
  protected readonly groupName = signal('');
  protected readonly searching = signal(false);
  protected readonly failed = signal(false);

  /** Descarta resposta ANTIGA que chega depois da nova (busca por letra). */
  private queryToken = 0;

  private readonly fora = computed(() => new Set(this.exclude()));

  /**
   * A primeira busca é no `ngOnInit`, não no construtor: `listUsers` é
   * input REQUERIDO e ainda não chegou lá — ler antes lança, o catch
   * transformava o erro em "falhou a busca" e a lista nascia vazia.
   */
  ngOnInit(): void {
    void this.runQuery('');
  }

  protected onQuery(value: string): void {
    this.query.set(value);
    void this.runQuery(value);
  }

  protected choose(person: ChatParticipant): void {
    if (this.mode() === 'group') {
      this.chosen.update((list) => [...list, person]);
      this.results.update((list) => list.filter((p) => p.id !== person.id));
      return;
    }
    this.picked.emit(person);
  }

  protected unchoose(id: string): void {
    this.chosen.update((list) => list.filter((p) => p.id !== id));
    void this.runQuery(this.query());
  }

  protected confirmGroup(): void {
    this.createdGroup.emit({ name: this.groupName().trim(), people: this.chosen() });
  }

  private async runQuery(value: string): Promise<void> {
    const token = ++this.queryToken;
    this.searching.set(true);
    this.failed.set(false);
    try {
      const people = await this.listUsers()(value);
      if (token !== this.queryToken) return; // resposta velha: descarta
      const escolhidos = new Set(this.chosen().map((p) => p.id));
      this.results.set(people.filter((p) => !this.fora().has(p.id) && !escolhidos.has(p.id)));
    } catch {
      if (token !== this.queryToken) return;
      this.results.set([]);
      this.failed.set(true); // falha vira aviso, não lista vazia silenciosa
    } finally {
      if (token === this.queryToken) this.searching.set(false);
    }
  }
}
