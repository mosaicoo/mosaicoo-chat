import { ChatEngine } from '../engine/engine';
import { ChatMessage } from '../model/types';

/** Origem do aviso: mensagem comum ou menção direta ao usuário. */
export type ChatNotificationKind = 'message' | 'mention';

/**
 * Aviso pendente — o item que o HOST exibe no sino do topbar.
 * Já vem com título/autor resolvidos: o host não precisa consultar o
 * motor para desenhar a lista.
 */
export interface ChatNotification {
  /** = id da mensagem (idempotente: replay não duplica). */
  id: string;
  conversationId: string;
  conversationTitle: string;
  authorId: string;
  authorName: string;
  /** Prévia do texto; vazio quando a mensagem é só anexo. */
  text: string;
  hasAttachments: boolean;
  kind: ChatNotificationKind;
  createdAt: string;
}

export interface NotificationFeedState {
  /** Mais recentes primeiro. */
  readonly items: readonly ChatNotification[];
  readonly count: number;
  readonly mentionCount: number;
}

export interface CreateNotificationFeedOptions {
  /** `mentions` só avisa quando o usuário é mencionado. Default: `all`. */
  only?: 'all' | 'mentions';
  /** Máximo retido; as mais antigas caem. Default 50. */
  maxItems?: number;
  /**
   * O host informa o que está VISÍVEL na tela (painel aberto, aba em
   * foco): conversa visível não gera aviso. Sem isso, tudo avisa — e o
   * aviso some sozinho quando a conversa é lida (`after:read`).
   */
  isVisible?: (conversationId: string) => boolean;
  /**
   * Textos de reserva quando a conversa não tem título ou o autor não está
   * na lista de participantes. O core é headless e NÃO tem idioma: quem
   * traduz é a camada de cima (a UI passa os rótulos de `MCH_LABELS`).
   * Default: string vazia — nunca um idioma escolhido pela lib.
   */
  fallbacks?: { conversationTitle?: string; authorName?: string };
}

function freezeState(items: ChatNotification[]): NotificationFeedState {
  return Object.freeze({
    items: Object.freeze([...items]),
    count: items.length,
    mentionCount: items.filter((n) => n.kind === 'mention').length,
  });
}

/**
 * Central de avisos HEADLESS — a ponte entre o motor e a UI de notificação
 * do host (o sino do topbar, um badge, um contador em app de terceiro…).
 *
 * Escuta os eventos remotos do motor e mantém a fila de pendências; ler a
 * conversa (`markRead`) limpa os avisos dela automaticamente. Zero
 * dependências: nada de Angular, DOM ou Notification API aqui — quem
 * mostra é a camada de cima.
 */
export class NotificationFeed {
  private items: ChatNotification[] = [];
  private current: NotificationFeedState = freezeState([]);
  private listeners = new Set<(state: NotificationFeedState) => void>();
  private offs: (() => void)[] = [];

  constructor(
    private readonly engine: ChatEngine,
    private readonly options: CreateNotificationFeedOptions = {},
  ) {
    this.offs.push(
      engine.on('after:remote', (event) => {
        if (event.type === 'message') return this.ingest(event.message);
        // o aviso é uma CHAMADA PARA AÇÃO, não histórico: apagada antes de
        // ser lida deixa de existir aqui (a lápide continua na conversa —
        // é lá que o rastro pertence). Editada atualiza o texto: avisar com
        // a versão antiga é pior do que não avisar.
        if (event.type === 'message-updated') return this.revise(event.message);
      }),
    );
    // leu a conversa = pendências dela deixam de existir
    this.offs.push(
      engine.on('after:read', ({ conversationId }) => this.clearConversation(conversationId)),
    );
  }

  get state(): NotificationFeedState {
    return this.current;
  }

  subscribe(listener: (state: NotificationFeedState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Remove um aviso (o usuário clicou nele ou dispensou). */
  dismiss(id: string): void {
    const next = this.items.filter((n) => n.id !== id);
    if (next.length !== this.items.length) this.commit(next);
  }

  dismissAll(): void {
    if (this.items.length) this.commit([]);
  }

  clearConversation(conversationId: string): void {
    const next = this.items.filter((n) => n.conversationId !== conversationId);
    if (next.length !== this.items.length) this.commit(next);
  }

  destroy(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.listeners.clear();
  }

  // ---------------------------------------------------------------------

  private ingest(message: ChatMessage): void {
    const me = this.engine.state.currentUserId;
    if (message.authorId === me) return; // eco da própria mensagem
    if (message.deletedAt) return;
    if (this.items.some((n) => n.id === message.id)) return; // idempotente

    const mentioned = !!message.mentions?.includes(me);
    if ((this.options.only ?? 'all') === 'mentions' && !mentioned) return;
    if (this.options.isVisible?.(message.conversationId)) return;

    const conversation = this.engine.query.conversation(message.conversationId);
    if (!conversation) return;
    // silenciada não INTERROMPE (sino, SO). A não-lida continua contando na
    // lista: silenciar é "não me chame", não "esconda o que chegou".
    // Menção é a exceção clássica — falaram COM você, não perto de você.
    if (conversation.muted && !mentioned) return;
    const author = conversation.participants.find((p) => p.id === message.authorId);

    const notification: ChatNotification = Object.freeze({
      id: message.id,
      conversationId: message.conversationId,
      conversationTitle:
        conversation.title ??
        conversation.participants.find((p) => p.id !== me)?.name ??
        this.options.fallbacks?.conversationTitle ??
        '',
      authorId: message.authorId,
      authorName: author?.name ?? this.options.fallbacks?.authorName ?? '',
      text: message.text ?? '',
      hasAttachments: !!message.attachments?.length,
      kind: mentioned ? 'mention' : 'message',
      createdAt: message.createdAt,
    });

    const maxItems = this.options.maxItems ?? 50;
    this.commit([notification, ...this.items].slice(0, maxItems));
  }

  /**
   * A mensagem de um aviso PENDENTE mudou no servidor.
   * - apagada → o aviso sai (não há o que ler);
   * - editada → o aviso passa a mostrar o texto atual.
   * Mensagem que não estava na fila é ignorada: `message-updated` não cria
   * aviso (quem cria é `message`).
   */
  private revise(message: ChatMessage): void {
    const index = this.items.findIndex((n) => n.id === message.id);
    if (index < 0) return;

    if (message.deletedAt) {
      this.commit(this.items.filter((n) => n.id !== message.id));
      return;
    }

    const previous = this.items[index];
    const text = message.text ?? '';
    const hasAttachments = !!message.attachments?.length;
    if (previous.text === text && previous.hasAttachments === hasAttachments) return;

    const items = [...this.items];
    items[index] = Object.freeze({ ...previous, text, hasAttachments });
    this.commit(items);
  }

  private commit(items: ChatNotification[]): void {
    this.items = items;
    this.current = freezeState(items);
    for (const listener of [...this.listeners]) listener(this.current);
  }
}

/** Cria a central de avisos de uma sessão (uma por motor). */
export function createNotificationFeed(
  engine: ChatEngine,
  options?: CreateNotificationFeedOptions,
): NotificationFeed {
  return new NotificationFeed(engine, options);
}
