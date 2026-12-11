import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  ElementRef,
  OnDestroy,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { ChatMessage, ChatParticipant } from '@mosaicoo/chat/core';

import { MchIcon } from '../shared/mch-icon';
import { MCH_LABELS } from '../shared/labels';

/** Quantas barras a onda desenha — e quantos "traços" a reprodução percorre. */
const BARRAS_DA_ONDA = 40;

/** Rascunho de UMA conversa: o texto e a conversa a que ele pertence. */
export interface ChatDraft {
  readonly key: string;
  readonly text: string;
}

/**
 * Teto padrão de texto por mensagem: 8.192 caracteres.
 *
 * Recusar no cliente devolve o texto ao autor com o motivo, em vez de o
 * texto sumir num erro do servidor.
 *
 * A medida é `String.length` (unidades UTF-16), a mesma de `string.Length`
 * no .NET e equivalentes: o mesmo texto dá o mesmo número dos dois lados,
 * inclusive com acento (emoji fora do BMP conta 2 nos dois).
 *
 * O host ajusta com [maxTextChars] e deve alinhar ao SEU servidor — quem
 * recusa de verdade é ele. `0` desliga a checagem.
 */
export const DEFAULT_MAX_TEXT_CHARS = 8192;

/**
 * Composer — escrever/enviar, com contexto de RESPOSTA (citação), EDIÇÃO,
 * ANEXOS (📎, capability do host), ÁUDIO (🎤, quando o navegador suporta) e
 * sugestões de MENÇÃO `@`. Componente "burro": emite texto/arquivos; quem
 * executa comandos no motor é o painel/host. Enter envia; Shift+Enter
 * quebra linha; com sugestões abertas, Enter escolhe a primeira.
 */
@Component({
  selector: 'mos-chat-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MchIcon],
  template: `
    @if (editing(); as message) {
      <div class="mch-context">
        <span class="mch-context-label">{{ labels.editing }}</span>
        <span class="mch-context-text">{{ message.text }}</span>
        <button type="button" class="mch-context-cancel" [attr.aria-label]="labels.cancelEdit"
          (click)="cancelEdit.emit()"><mch-icon name="close" [size]="14" /></button>
      </div>
    } @else if (replyTo(); as message) {
      <div class="mch-context">
        <span class="mch-context-label">{{ labels.replyingTo(replyAuthor() ?? '') }}</span>
        <span class="mch-context-text">{{ message.text }}</span>
        <button type="button" class="mch-context-cancel" [attr.aria-label]="labels.cancelReply"
          (click)="cancelReply.emit()"><mch-icon name="close" [size]="14" /></button>
      </div>
    }
    @if (recording()) {
      <!--
        BARRA DE GRAVAÇÃO — enquanto grava, ela ocupa o lugar do composer.
        Sem isto o usuário não sabia quanto tempo já gravou, não podia
        desistir (só parar e depois remover o chip) e não podia conferir
        antes de mandar.
      -->
      <div class="mch-rec-bar" role="group" [attr.aria-label]="labels.recordingBar">
        <button
          type="button"
          class="mch-rec-cancel"
          [title]="labels.cancelRecording"
          [attr.aria-label]="labels.cancelRecording"
          (click)="cancelRecording()"
        >
          <mch-icon name="trash" [size]="17" />
        </button>

        <span class="mch-rec-time" aria-live="off">
          <span class="mch-rec-dot" [class.mch-rec-paused]="paused()" aria-hidden="true"></span>
          {{ elapsedLabel() }}
        </span>

        <span class="mch-rec-wave"><canvas #wave aria-hidden="true"></canvas></span>

        @if (paused()) {
          <!-- pausado: dá para OUVIR o que já foi gravado… -->
          <button
            type="button"
            class="mch-tool"
            [title]="playing() ? labels.stopPreview : labels.playPreview"
            [attr.aria-label]="playing() ? labels.stopPreview : labels.playPreview"
            (click)="togglePreview()"
          >
            <mch-icon [name]="playing() ? 'stop' : 'play'" [size]="18" />
          </button>
          <!-- …e o 🎤 CONTINUA a gravação de onde parou -->
          <button
            type="button"
            class="mch-tool"
            [title]="labels.resumeRecording"
            [attr.aria-label]="labels.resumeRecording"
            (click)="resumeRecording()"
          >
            <mch-icon name="mic" [size]="18" />
          </button>
        } @else {
          <button
            type="button"
            class="mch-tool"
            [title]="labels.pauseRecording"
            [attr.aria-label]="labels.pauseRecording"
            [disabled]="!pauseSupported"
            (click)="pauseRecording()"
          >
            <mch-icon name="stop" [size]="18" />
          </button>
        }

        <button
          type="button"
          class="mch-send"
          [attr.aria-label]="labels.send"
          (click)="finishRecording()"
        >
          <mch-icon name="send" [size]="18" />
        </button>
      </div>
    }
    <!--
      A linha do composer é ESCONDIDA, não removida, durante a gravação: o
      textarea sustenta o viewChild.required e guarda o rascunho. Tirá-lo
      do DOM derrubava a query (NG0951) e perdia o texto digitado.
    -->
    <div class="mch-composer-row" [class.mch-oculto]="recording()">
      @if (suggestions().length) {
        <ul class="mch-suggestions" role="listbox" [attr.aria-label]="labels.mentionParticipant">
          @for (candidate of suggestions(); track candidate.id) {
            <li role="option" [attr.aria-selected]="$first">
              <button type="button" (mousedown)="$event.preventDefault()" (click)="pick(candidate)">
                &#64;{{ candidate.name }}
              </button>
            </li>
          }
        </ul>
      }
      @if (canAttach()) {
        <input
          #file
          type="file"
          multiple
          class="mch-hidden-input"
          aria-hidden="true"
          tabindex="-1"
          (change)="onFilesChosen(file)"
        />
        <button
          type="button"
          class="mch-tool"
          [title]="labels.attachFile"
          [disabled]="disabled()"
          (click)="file.click()"
        >
          <mch-icon name="attach" [size]="18" />
        </button>
      }
      @if (canRecord() && recordingSupported) {
        <button
          type="button"
          class="mch-tool"
          [title]="labels.recordAudio"
          [disabled]="disabled()"
          (click)="startRecording()"
        >
          <mch-icon name="mic" [size]="18" />
        </button>
      }
      <textarea
        #box
        rows="1"
        [placeholder]="placeholder() ?? labels.messagePlaceholder"
        [disabled]="disabled()"
        [attr.aria-label]="labels.writeMessage"
        (keydown)="onKeydown($event)"
        (input)="onInput()"
      ></textarea>
      <!--
        O texto é a ferramenta principal: o enviar é SEMPRE o enviar, e o 🎤 fica
        com os outros utensílios. O áudio vai sozinho, como mensagem própria.
      -->
      <button
        type="button"
        class="mch-send"
        [disabled]="disabled() || overLimit()"
        [attr.aria-label]="labels.send"
        (click)="submit()"
      >
        <mch-icon name="send" [size]="18" />
      </button>
    </div>
    <!--
      Contador só na reta final; passando do teto ele vira aviso com o
      motivo. O role=status faz o leitor de tela anunciar sem roubar o
      foco de quem está escrevendo.
    -->
    @if (showCounter()) {
      <p class="mch-limit" [class.mch-over]="overLimit()" role="status">
        @if (overLimit()) {
          {{ labels.messageTooLong(maxTextChars()) }}
        } @else {
          {{ textLength() }}/{{ maxTextChars() }}
        }
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-family: var(--mch-font, var(--font-sans, system-ui, sans-serif));
    }

    .mch-context {
      display: flex;
      align-items: baseline;
      gap: 8px;
      padding: 6px 10px;
      border-inline-start: 3px solid var(--mch-accent, var(--brand-primary, #5e35b1));
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: color-mix(in srgb, currentColor 6%, transparent);
      font-size: 0.85em;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-context-label {
      flex: none;
      font-weight: 600;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-context-text {
      flex: 1;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      opacity: 0.85;
    }

    .mch-context-cancel {
      flex: none;
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font: inherit;
      opacity: 0.7;
    }

    /* barra de gravação: mesma altura da linha do composer, para a troca
       não empurrar o layout */
    /* dupla classe: .mch-composer-row aparece depois no arquivo e, com a
       mesma especificidade, o display dela venceria por ordem */
    .mch-composer-row.mch-oculto {
      display: none;
    }

    .mch-limit {
      margin: 0;
      padding-inline: 4px;
      font-size: 0.78em;
      text-align: end;
      opacity: 0.7;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
    }

    .mch-limit.mch-over {
      opacity: 1;
      color: var(--mch-danger, var(--color-danger, #b3261e));
    }

    .mch-rec-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 6px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
    }

    .mch-rec-cancel {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 36px;
      height: 36px;
      border: none;
      border-radius: 50%;
      background: transparent;
      color: var(--mch-danger, #b3261e);
      cursor: pointer;
    }

    .mch-rec-cancel:hover {
      background: color-mix(in srgb, var(--mch-danger, #b3261e) 12%, transparent);
    }

    .mch-rec-time {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: none;
      font-variant-numeric: tabular-nums;
      font-size: var(--mch-body-size, 12px);
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
    }

    .mch-rec-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--mch-danger, #b3261e);
      animation: mch-pulsar 1.2s ease-in-out infinite;
    }

    /* pausado: o ponto para de piscar — o estado se lê sem texto */
    .mch-rec-dot.mch-rec-paused {
      animation: none;
      opacity: 0.4;
    }

    @keyframes mch-pulsar {
      50% {
        opacity: 0.25;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .mch-rec-dot {
        animation: none;
      }
    }

    .mch-rec-wave {
      flex: 1;
      min-width: 0;
      height: 28px;
      color: var(--mch-accent, var(--brand-primary, #5e35b1));
    }

    .mch-rec-wave canvas {
      display: block;
      width: 100%;
      height: 100%;
    }

    .mch-composer-row {
      position: relative;
      display: flex;
      align-items: flex-end;
      gap: 8px;
    }

    .mch-suggestions {
      position: absolute;
      inset-block-end: calc(100% + 4px);
      inset-inline-start: 0;
      z-index: 2;
      margin: 0;
      padding: 4px;
      list-style: none;
      display: flex;
      flex-direction: column;
      min-width: 200px;
      max-height: 180px;
      overflow-y: auto;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.12);
    }

    .mch-suggestions button {
      width: 100%;
      padding: 6px 10px;
      border: none;
      border-radius: var(--mch-radius-sm, var(--radius-sm, 6px));
      background: transparent;
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
      text-align: start;
      cursor: pointer;
    }

    .mch-suggestions button:hover,
    .mch-suggestions li:first-child button {
      background: color-mix(
        in srgb,
        var(--mch-accent, var(--brand-primary, #5e35b1)) 12%,
        transparent
      );
    }

    .mch-hidden-input {
      display: none;
    }

    .mch-tool {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border: 1px solid var(--mch-border, var(--color-border, #e3e0ea));
      border-radius: 50%;
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-muted, var(--color-muted, #6f6a7c));
      font: inherit;
      cursor: pointer;
    }

    .mch-tool.mch-recording {
      background: var(--mch-danger, #b3261e);
      color: #fff;
      border-color: transparent;
    }

    .mch-tool:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    textarea {
      flex: 1;
      resize: none;
      field-sizing: content;
      max-height: 8lh;
      padding: 10px 14px;
      border: 1px solid var(--mch-border-strong, var(--color-border, #c9c4d4));
      border-radius: var(--mch-radius, var(--radius-md, 10px));
      background: var(--mch-panel-bg, var(--color-panel, #fff));
      color: var(--mch-foreground, var(--color-foreground, #241f33));
      font: inherit;
    }

    textarea:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }

    .mch-send {
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 42px;
      height: 42px;
      border: none;
      border-radius: 50%;
      background: var(--mch-accent, var(--brand-primary, #5e35b1));
      color: var(--mch-accent-contrast, #fff);
      font: inherit;
      cursor: pointer;
    }

    .mch-send:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .mch-send:focus-visible {
      outline: none;
      box-shadow: var(--mch-focus-ring, 0 0 0 3px rgba(94, 53, 177, 0.35));
    }
  `,
})
export class MosChatComposer implements OnDestroy {
  protected readonly labels = inject(MCH_LABELS);
  private readonly injector = inject(Injector);

  readonly disabled = input(false);
  /** Sem valor, usa o texto do idioma corrente (MCH_LABELS). */
  readonly placeholder = input<string | null>(null);
  /** Mensagem sendo respondida (citação) — controlada pelo painel/host. */
  readonly replyTo = input<ChatMessage | null>(null);
  /** Nome do autor da citada, para o rótulo do contexto. */
  readonly replyAuthor = input<string | null>(null);
  /** Mensagem em edição — o texto dela pré-carrega o campo. */
  readonly editing = input<ChatMessage | null>(null);
  /** Exibe o 📎 (o host tem a capability de upload). */
  readonly canAttach = input(false);
  /** Exibe o 🎤 (junto com o suporte do navegador a MediaRecorder). */
  readonly canRecord = input(false);
  /** Participantes sugeríveis ao digitar `@` (o painel passa o roster). */
  readonly mentionCandidates = input<readonly ChatParticipant[]>([]);
  /** Permite confirmar sem texto (há anexos pendentes no painel). */
  readonly allowEmpty = input(false);
  /**
   * Rascunho a restaurar. Carrega a CHAVE da conversa de propósito: dois
   * rascunhos vazios são strings iguais, e um `computed` de string não
   * propagaria a troca de conversa (igualdade por Object.is) — o campo
   * ficaria com o texto da conversa anterior.
   */
  readonly draft = input<ChatDraft | null>(null);

  /**
   * Teto de caracteres por mensagem. Alinhe ao servidor do host; `0`
   * desliga a checagem (para quem não tem limite ou prefere a recusa do
   * próprio servidor).
   */
  readonly maxTextChars = input(DEFAULT_MAX_TEXT_CHARS);

  /** Texto confirmado (Enter/botão), já aparado. */
  readonly submitted = output<string>();
  /** O usuário está digitando (base do sinal typing do transporte). */
  readonly typed = output<void>();
  /** Texto atual, para quem guarda o rascunho. */
  readonly draftChange = output<string>();
  /** Arquivos escolhidos no 📎 (o painel faz o upload via adapter). */
  readonly filesPicked = output<File[]>();
  /** Áudio gravado no 🎤 (mesmo fluxo de upload dos arquivos). */
  readonly recorded = output<File>();
  readonly cancelReply = output<void>();
  readonly cancelEdit = output<void>();

  /** Passou do teto: enviar fica bloqueado e o aviso aparece. */
  protected readonly overLimit = computed(() => {
    const max = this.maxTextChars();
    return max > 0 && this.textLength() > max;
  });

  /**
   * O contador só aparece na reta final (últimos 10%). Mostrá-lo o tempo
   * todo transformaria uma régua de 8 mil caracteres — que ninguém alcança
   * escrevendo — em ruído permanente na tela.
   */
  protected readonly showCounter = computed(() => {
    const max = this.maxTextChars();
    return max > 0 && this.textLength() > max * 0.9;
  });

  protected readonly recording = signal(false);
  protected readonly paused = signal(false);
  protected readonly playing = signal(false);
  /** Segundos gravados — não corre enquanto pausado. */
  protected readonly elapsed = signal(0);
  /** Posição da reprodução (null = não está ouvindo). */
  protected readonly playbackTime = signal<number | null>(null);
  /** Alturas da última leitura do analisador — a onda que foi gravada. */
  private barras: number[] = [];

  /** `pause()` não existe em todo navegador: sem ele o botão fica inerte
   *  em vez de mentir que pausou. */
  protected readonly pauseSupported =
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.prototype?.pause === 'function';

  /** Ouvindo, mostra ONDE está; senão, quanto já foi gravado. */
  protected readonly elapsedLabel = computed(() => {
    const ouvindo = this.playbackTime();
    const total = Math.floor(ouvindo ?? this.elapsed());
    const min = Math.floor(total / 60);
    return `${min}:${String(total % 60).padStart(2, '0')}`;
  });

  /**
   * Tamanho do texto atual. O textarea é NÃO-controlado (o valor vive no
   * DOM), então o contador precisa de um signal próprio — atualizado no
   * `input`, que é o único evento que pega TODO caminho de entrada:
   * digitar, colar e arrastar texto (colar não dispara `keydown`).
   */
  protected readonly textLength = signal(0);
  /** Query de menção ativa (texto após o `@` sob o cursor) ou null. */
  private readonly mentionQuery = signal<string | null>(null);

  protected readonly recordingSupported =
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia;

  protected readonly suggestions = computed(() => {
    const query = this.mentionQuery();
    if (query === null) return [];
    const needle = query.toLocaleLowerCase();
    return this.mentionCandidates()
      .filter((p) => p.name.toLocaleLowerCase().startsWith(needle))
      .slice(0, 6);
  });

  private readonly box = viewChild.required<ElementRef<HTMLTextAreaElement>>('box');
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  /** Sai por `cancelRecording`: o `onstop` é o mesmo, o desfecho não. */
  private cancelado = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private previewUrl: string | null = null;
  private previewAudio: HTMLAudioElement | null = null;
  private audioContext: AudioContext | null = null;
  private frame: number | null = null;
  private readonly wave = viewChild<ElementRef<HTMLCanvasElement>>('wave');

  constructor() {
    // entrar/sair do modo edição pré-carrega/limpa o campo
    effect(() => {
      const editing = this.editing();
      const draft = this.draft();
      const box = this.box().nativeElement;
      const next = editing?.text ?? draft?.text ?? '';
      // só escreve quando MUDA: reescrever o mesmo texto joga o cursor
      // para o fim em alguns navegadores
      if (box.value !== next) box.value = next;
      this.medirTexto(next); // rascunho/edição entram sem passar pelo input
      if (editing) box.focus();
    });
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      const [first] = this.suggestions();
      if (first) this.pick(first);
      else this.submit();
      return;
    }
    if (event.key === 'Escape' && this.mentionQuery() !== null) {
      this.mentionQuery.set(null);
      return;
    }
    this.typed.emit();
    this.draftChange.emit(this.box().nativeElement.value);
  }

  /** Detecta `@query` imediatamente antes do cursor (sem espaço no meio). */
  protected onInput(): void {
    const box = this.box().nativeElement;
    this.medirTexto(box.value);
    const upToCaret = box.value.slice(0, box.selectionStart ?? box.value.length);
    const match = /(^|\s)@([^\s@]*)$/.exec(upToCaret);
    this.mentionQuery.set(match ? match[2] : null);
  }

  protected pick(candidate: ChatParticipant): void {
    const box = this.box().nativeElement;
    const caret = box.selectionStart ?? box.value.length;
    const upToCaret = box.value.slice(0, caret);
    const start = upToCaret.lastIndexOf('@');
    box.value = `${box.value.slice(0, start)}@${candidate.name} ${box.value.slice(caret)}`;
    this.mentionQuery.set(null);
    box.focus();
  }

  /**
   * Mede o que SERÁ enviado (aparado), não o que está na caixa: o submit
   * manda `trim()`, e contar diferente faria o aviso discordar do envio.
   */
  private medirTexto(valor: string): void {
    this.textLength.set(valor.trim().length);
  }

  protected onFilesChosen(inputEl: HTMLInputElement): void {
    const files = [...(inputEl.files ?? [])];
    inputEl.value = ''; // escolher o MESMO arquivo de novo volta a disparar
    if (files.length) this.filesPicked.emit(files);
  }

  /**
   * Fechar a conversa no meio da gravação NÃO pode deixar o microfone
   * ligado — o navegador continuaria mostrando o indicador de captura e o
   * usuário acharia, com razão, que o app está gravando escondido.
   */
  ngOnDestroy(): void {
    this.encerrar();
  }

  /**
   * Começa a gravar.
   *
   * `start(1000)` (com fatia) em vez de `start()`: sem fatia o
   * MediaRecorder só entrega os dados no fim, e aí não haveria como TOCAR
   * o que já foi gravado durante a pausa. Com fatia os pedaços chegam a
   * cada segundo e a prévia é montada a partir deles.
   */
  protected async startRecording(): Promise<void> {
    if (this.recording()) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.stream = stream;
      this.chunks = [];
      this.cancelado = false;
      this.recorder = new MediaRecorder(stream);
      this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      this.recorder.onstop = () => this.aoParar();
      this.recorder.start(1000);
      this.elapsed.set(0);
      this.paused.set(false);
      this.recording.set(true);
      this.iniciarCronometro();
      // DEPOIS da renderização: a barra (e o canvas) nascem do @if que
      // acabou de virar true — aqui o viewChild ainda é undefined e a onda
      // ficava vazia, sem erro nenhum
      afterNextRender(() => this.iniciarOnda(stream), { injector: this.injector });
    } catch {
      // permissão negada/sem microfone: segue sem gravar
      this.encerrar();
    }
  }

  /** Pausa a captura e libera a prévia do que já foi gravado. */
  protected pauseRecording(): void {
    if (!this.recorder || this.paused()) return;
    this.recorder.pause();
    this.paused.set(true);
    this.pararCronometro();
    this.pararOnda();
    this.prepararPrevia();
    // a barra troca de botões ao pausar e o canvas muda de largura; sem
    // redesenhar, a onda congelada fica esticada na medida antiga
    afterNextRender(() => this.desenharOnda(1), { injector: this.injector });
  }

  /** Continua de onde parou — o áudio final é um só, contínuo. */
  protected resumeRecording(): void {
    if (!this.recorder || !this.paused()) return;
    this.descartarPrevia();
    this.recorder.resume();
    this.paused.set(false);
    this.iniciarCronometro();
    const stream = this.stream;
    if (stream) afterNextRender(() => this.iniciarOnda(stream), { injector: this.injector });
  }

  /** Ouve o trecho já gravado enquanto está pausado. */
  protected togglePreview(): void {
    const audio = this.previewAudio;
    if (!audio) return;
    if (this.playing()) {
      this.pararReproducao();
      return;
    }
    void audio.play().then(
      () => {
        this.playing.set(true);
        this.acompanharReproducao();
      },
      () => this.playing.set(false),
    );
  }

  /**
   * Cursor da reprodução: percorre as barras e leva o cronômetro junto,
   * para se ver em que ponto do áudio a escuta está.
   *
   * O total vem do NOSSO cronômetro, não de `audio.duration`: o webm do
   * MediaRecorder costuma reportar duração `Infinity` até ser buscado, e
   * aí a barra nunca andaria.
   */
  private acompanharReproducao(): void {
    const audio = this.previewAudio;
    const total = this.elapsed();
    if (!audio || total <= 0) return;
    const passo = (): void => {
      if (!this.playing()) return;
      const decorrido = Math.min(audio.currentTime, total);
      this.playbackTime.set(decorrido);
      this.desenharOnda(decorrido / total);
      this.frame = requestAnimationFrame(passo);
    };
    this.frame = requestAnimationFrame(passo);
  }

  private pararReproducao(): void {
    const audio = this.previewAudio;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    this.playing.set(false);
    this.playbackTime.set(null);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.desenharOnda(1); // volta a mostrar a onda inteira
  }

  /** Desiste: nada é emitido, nada vira anexo. */
  protected cancelRecording(): void {
    this.cancelado = true;
    this.recorder?.stop(); // dispara `aoParar`, que respeita a bandeira
  }

  /** Conclui e entrega o arquivo — o envio é de quem escuta o output. */
  protected finishRecording(): void {
    this.recorder?.stop();
  }

  private aoParar(): void {
    const type = this.recorder?.mimeType || 'audio/webm';
    const pedacos = this.chunks;
    const cancelado = this.cancelado;
    this.encerrar();
    if (!cancelado && pedacos.length) {
      this.recorded.emit(new File(pedacos, `audio-${Date.now()}.webm`, { type }));
    }
  }

  /** Um lugar só para desligar tudo — stream, cronômetro, onda e prévia. */
  private encerrar(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.recorder = null;
    this.chunks = [];
    this.cancelado = false;
    this.pararCronometro();
    this.pararOnda();
    this.descartarPrevia();
    this.paused.set(false);
    this.recording.set(false);
    this.elapsed.set(0);
    this.playbackTime.set(null);
    this.barras = [];
  }

  /**
   * ONDA AO VIVO — barras desenhadas em CANVAS, não em DOM.
   *
   * São dezenas de barras a cada quadro: em DOM isso seria dezenas de
   * mutações 60 vezes por segundo, com detecção de mudança junto. No
   * canvas é um desenho e nada mais.
   *
   * A cor vem do `getComputedStyle` porque canvas não herda token de CSS
   * — assim a onda acompanha o tema do host em vez de fixar um roxo.
   */
  private iniciarOnda(stream: MediaStream): void {
    const canvas = this.wave()?.nativeElement;
    if (!canvas || typeof AudioContext === 'undefined') return;
    this.pararOnda();

    const contexto = new AudioContext();
    const analisador = contexto.createAnalyser();
    analisador.fftSize = 256;
    contexto.createMediaStreamSource(stream).connect(analisador);
    this.audioContext = contexto;

    const amostras = new Uint8Array(analisador.frequencyBinCount);
    const pintar = (): void => {
      analisador.getByteFrequencyData(amostras);
      // guarda as alturas: são elas que a reprodução vai reexibir com o
      // cursor por cima, sem inventar uma onda diferente da gravada
      const total = Math.min(BARRAS_DA_ONDA, amostras.length);
      const novas: number[] = [];
      for (let i = 0; i < total; i++) {
        novas.push(amostras[Math.floor((i * amostras.length) / total)] / 255);
      }
      this.barras = novas;
      this.desenharOnda(1); // gravando: tudo "já percorrido"
      this.frame = requestAnimationFrame(pintar);
    };
    this.frame = requestAnimationFrame(pintar);
  }

  /**
   * Desenha as barras; `progresso` (0..1) diz até onde o áudio já foi
   * percorrido na reprodução. O trecho já ouvido fica na cor da marca e o
   * restante apagado — é o que mostra em qual traço a reprodução está.
   */
  private desenharOnda(progresso: number): void {
    const canvas = this.wave()?.nativeElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const largura = (canvas.width = canvas.clientWidth);
    const altura = (canvas.height = canvas.clientHeight);
    const estilo = getComputedStyle(canvas);
    const cor = estilo.color || '#5e35b1';

    ctx.clearRect(0, 0, largura, altura);
    const total = this.barras.length || BARRAS_DA_ONDA;
    const passo = largura / total;
    const limite = progresso * total;
    for (let i = 0; i < total; i++) {
      const h = Math.max(2, (this.barras[i] ?? 0) * altura);
      ctx.globalAlpha = i <= limite ? 1 : 0.28;
      ctx.fillStyle = cor;
      ctx.fillRect(i * passo, (altura - h) / 2, Math.max(1, passo - 2), h);
    }
    ctx.globalAlpha = 1;
  }

  private pararOnda(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
    void this.audioContext?.close().catch(() => undefined);
    this.audioContext = null;
  }

  private iniciarCronometro(): void {
    this.pararCronometro();
    this.timer = setInterval(() => this.elapsed.update((s) => s + 1), 1000);
  }

  private pararCronometro(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private prepararPrevia(): void {
    this.descartarPrevia();
    if (!this.chunks.length || typeof URL?.createObjectURL !== 'function') return;
    this.previewUrl = URL.createObjectURL(new Blob(this.chunks));
    this.previewAudio = new Audio(this.previewUrl);
    this.previewAudio.onended = () => this.pararReproducao();
  }

  private descartarPrevia(): void {
    this.playbackTime.set(null);
    this.previewAudio?.pause();
    this.previewAudio = null;
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
    this.playing.set(false);
  }

  protected submit(): void {
    const box = this.box().nativeElement;
    const text = box.value.trim();
    this.mentionQuery.set(null);
    if (!text && !this.allowEmpty()) return;
    // o texto NÃO é limpo aqui: quem escreveu demais tem de poder cortar o
    // que sobrou, não recomeçar
    if (this.overLimit()) return;
    this.submitted.emit(text);
    box.value = '';
    this.draftChange.emit(''); // enviou: o rascunho morre junto
  }
}
