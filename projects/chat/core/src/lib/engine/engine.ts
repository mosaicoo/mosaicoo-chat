import { cancelable, Emitter } from '../events/emitter';
import {
  CancelableEvent,
  ChatAction,
  ChatHostContext,
  ChatMessage,
  ChatParticipant,
  Conversation,
  ParticipantRole,
} from '../model/types';
import { ChatState, ChatStore, freezeConversation, freezeMessage } from '../state/store';
import {
  ChatCommand,
  CommandResult,
  RemoteChatEvent,
  SendCommand,
} from './commands';

/** Mudança estrutural numa conversa. */
export interface ConversationChange {
  change: 'create' | 'archive' | 'rename' | 'pin' | 'mute' | 'participants' | 'role';
  /** Ausente na criação (base do rollback do binder). */
  previous?: Conversation;
  conversation: Conversation;
}

/** Eventos do motor. `before:*` são canceláveis; `persist:error` sinaliza
 * rollback/falha vindos do binder de adapter (fluxo otimista). */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- must stay a type alias to satisfy Emitter's Record<string, unknown> constraint
export type ChatEngineEvents = {
  'before:send': CancelableEvent<ChatMessage>;
  'after:send': ChatMessage;
  'before:edit': CancelableEvent<{ previous: ChatMessage; next: ChatMessage }>;
  'after:edit': { previous: ChatMessage; next: ChatMessage };
  'before:delete': CancelableEvent<ChatMessage>;
  'after:delete': { previous: ChatMessage; next: ChatMessage };
  'after:react': { previous: ChatMessage; next: ChatMessage };
  'after:read': { conversationId: string };
  'after:remote': RemoteChatEvent;
  'after:conversation': ConversationChange;
  'persist:error': { message?: ChatMessage; conversation?: Conversation; reason?: string };
};

export interface CreateChatOptions {
  /** Usuário "logado" desta sessão (autor dos comandos). */
  currentUserId: string;
  conversations?: Conversation[];
  /** Seed de mensagens (qualquer conversa; agrupadas por conversationId). */
  messages?: ChatMessage[];
  readOnly?: boolean;
  /** Permissões/locale do host (veto adicional — nunca amplia). */
  host?: ChatHostContext;
  /** Máximo de conversas fixadas no topo (default 3). */
  maxPinned?: number;
  /** Relógio injetável (testes/reprodutibilidade). Default: ISO de agora. */
  now?: () => string;
  /** Gerador de id de mensagem injetável. Default: único por sessão. */
  newId?: () => string;
}

const ok = (messageId?: string): CommandResult =>
  messageId === undefined ? { ok: true } : { ok: true, messageId };
const fail = (error: string): CommandResult => ({ ok: false, error });

/** Instante da mensagem para ordenação (ISO com offset é normalizado). */
const instant = (message: ChatMessage | undefined): number => {
  if (!message) return 0;
  const t = Date.parse(message.createdAt);
  return Number.isNaN(t) ? 0 : t;
};

/**
 * Motor headless de conversas.
 *
 * Estado imutável + comandos + eventos. Não conhece Angular, DOM, adapter
 * nem transporte: persistência e tempo real chegam por fora
 * (`bindAdapter`/`applyRemote`). Uma instância por sessão de usuário;
 * instâncias nunca compartilham nada.
 */
export class ChatEngine {
  private store: ChatStore;
  private events = new Emitter<ChatEngineEvents>();
  private counter = 0;
  private readonly now: () => string;
  private readonly newId: () => string;
  private readonly host?: ChatHostContext;
  private readonly maxPinned: number;

  readonly query = {
    conversation: (id: string): Conversation | undefined =>
      this.state.conversations.find((c) => c.id === id),
    messagesOf: (conversationId: string): readonly ChatMessage[] =>
      this.state.messages[conversationId] ?? [],
    unreadTotal: (): number =>
      this.state.conversations.reduce((sum, c) => sum + (c.unreadCount ?? 0), 0),
  };

  constructor(options: CreateChatOptions) {
    this.host = options.host;
    this.maxPinned = options.maxPinned ?? 3;
    this.now = options.now ?? (() => new Date().toISOString());
    this.newId =
      options.newId ??
      (() => `m-${Date.now().toString(36)}-${(this.counter++).toString(36)}`);

    const grouped: Record<string, ChatMessage[]> = {};
    for (const message of options.messages ?? []) {
      (grouped[message.conversationId] ??= []).push(message);
    }
    // conversa sem lastMessage no seed deriva da mensagem mais recente
    // (senão a lista nasce sem prévia/ordenação até a primeira atividade)
    const conversations = (options.conversations ?? []).map((conversation) => {
      if (conversation.lastMessage) return conversation;
      const list = grouped[conversation.id];
      if (!list?.length) return conversation;
      const latest = list.reduce((a, b) => (instant(b) >= instant(a) ? b : a));
      return { ...conversation, lastMessage: latest };
    });
    this.store = new ChatStore({
      currentUserId: options.currentUserId,
      readOnly: options.readOnly ?? false,
      conversations: this.sorted(conversations),
      messages: grouped,
    });
  }

  get state(): ChatState {
    return this.store.state;
  }

  subscribe(listener: (state: ChatState) => void): () => void {
    return this.store.subscribe(listener);
  }

  on<K extends keyof ChatEngineEvents>(
    event: K,
    handler: (payload: ChatEngineEvents[K]) => void,
  ): () => void {
    return this.events.on(event, handler);
  }

  execute(command: ChatCommand): CommandResult {
    switch (command.type) {
      case 'send':
        return this.send(command);
      case 'resend':
        return this.resend(command.conversationId, command.messageId);
      case 'edit':
        return this.mutateMessage(command.conversationId, command.messageId, {
          guardOwn: true,
          hostAction: 'edit',
          make: (prev) => ({ ...prev, text: command.text, editedAt: this.now() }),
          beforeEvent: 'before:edit',
          afterEvent: 'after:edit',
        });
      case 'delete':
        return this.mutateMessage(command.conversationId, command.messageId, {
          guardOwn: true,
          hostAction: 'delete',
          make: (prev) => ({ ...prev, deletedAt: this.now() }),
          beforeEvent: 'before:delete',
          afterEvent: 'after:delete',
        });
      case 'react':
        return this.react(command.conversationId, command.messageId, command.emoji);
      case 'markRead':
        return this.markRead(command.conversationId);
      case 'markFailed':
        return this.markFailed(command);
      case 'revert':
        return this.revert(command.conversationId, command.message, command.reason);
      case 'ingest':
        return this.ingest(command.conversationId, command.messages, command.position);
      case 'upsertConversation':
        return this.upsertConversation(command.conversation);
      case 'applyRemote':
        return this.applyRemote(command.event);
      case 'createConversation':
        return this.createConversation(command.conversation);
      case 'archiveConversation':
        return this.archiveConversation(command.conversationId, command.archived);
      case 'renameConversation':
        return this.renameConversation(command.conversationId, command.title);
      case 'pinConversation':
        return this.pinConversation(command.conversationId, command.pinned);
      case 'muteConversation':
        return this.muteConversation(command.conversationId, command.muted);
      case 'addParticipant':
        return this.addParticipant(command.conversationId, command.participant);
      case 'removeParticipant':
        return this.removeParticipant(command.conversationId, command.participantId);
      case 'setParticipantRole':
        return this.setParticipantRole(
          command.conversationId,
          command.participantId,
          command.role,
        );
      case 'revertConversation':
        return this.revertConversationCmd(command);
    }
  }

  destroy(): void {
    this.events.clear();
    this.store.clear();
  }

  // -- comandos ---------------------------------------------------------------

  private send(command: SendCommand): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const conversation = this.query.conversation(command.conversationId);
    if (!conversation) return fail('conversation-not-found');
    if (conversation.archived) return fail('archived');

    if (conversation.broadcast) {
      const role = this.roleOf(conversation, this.state.currentUserId);
      if (role !== 'owner' && role !== 'admin') return fail('not-allowed');
    }
    if (!this.can('send', { conversation })) return fail('forbidden-by-host');

    const text = command.text?.trim();
    if (!text && !command.attachments?.length) return fail('empty-message');

    const message: ChatMessage = freezeMessage({
      id: command.id ?? this.newId(),
      conversationId: command.conversationId,
      authorId: this.state.currentUserId,
      ...(text ? { text } : {}),
      ...(command.attachments?.length ? { attachments: command.attachments } : {}),
      ...(command.replyToId ? { replyToId: command.replyToId } : {}),
      ...(command.mentions?.length ? { mentions: command.mentions } : {}),
      ...(command.forwarded ? { forwarded: true } : {}),
      status: 'sending',
      createdAt: command.createdAt ?? this.now(),
    });

    const before = cancelable(message);
    this.events.emit('before:send', before);
    if (before.canceled) return fail(before.reason ?? 'canceled');

    this.putMessage(message, { bumpConversation: true });
    this.events.emit('after:send', message);
    return ok(message.id);
  }

  /** Reenvio de falha: mesma mensagem/id volta a `sending` e o
   * `after:send` dispara a persistência de novo. */
  private resend(conversationId: string, messageId: string): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const conversation = this.query.conversation(conversationId);
    if (!conversation) return fail('conversation-not-found');
    if (conversation.archived) return fail('archived');
    const previous = this.query
      .messagesOf(conversationId)
      .find((m) => m.id === messageId);
    if (!previous) return fail('message-not-found');
    if (previous.authorId !== this.state.currentUserId) return fail('not-author');
    if (previous.status !== 'failed') return fail('not-failed');

    const retried = freezeMessage({ ...previous, status: 'sending' });
    this.putMessage(retried, { bumpConversation: false });
    this.events.emit('after:send', retried);
    return ok(retried.id);
  }

  private mutateMessage(
    conversationId: string,
    messageId: string,
    options: {
      guardOwn: boolean;
      hostAction: ChatAction;
      make: (prev: ChatMessage) => ChatMessage;
      beforeEvent?: 'before:edit' | 'before:delete';
      afterEvent: 'after:edit' | 'after:delete' | 'after:react';
    },
  ): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const conversation = this.query.conversation(conversationId);
    if (conversation?.archived) return fail('archived');
    const previous = this.query
      .messagesOf(conversationId)
      .find((m) => m.id === messageId);
    if (!previous) return fail('message-not-found');
    if (options.guardOwn && previous.authorId !== this.state.currentUserId) {
      return fail('not-author');
    }
    if (previous.deletedAt) return fail('deleted');
    if (!this.can(options.hostAction, { conversation, message: previous })) {
      return fail('forbidden-by-host');
    }

    const next = freezeMessage(options.make(previous));

    if (options.beforeEvent === 'before:edit') {
      const before = cancelable({ previous, next });
      this.events.emit('before:edit', before);
      if (before.canceled) return fail(before.reason ?? 'canceled');
    } else if (options.beforeEvent === 'before:delete') {
      const before = cancelable(previous);
      this.events.emit('before:delete', before);
      if (before.canceled) return fail(before.reason ?? 'canceled');
    }

    this.putMessage(next, { bumpConversation: false });
    this.events.emit(options.afterEvent, { previous, next });
    return ok(next.id);
  }

  private react(
    conversationId: string,
    messageId: string,
    emoji: string,
  ): CommandResult {
    return this.mutateMessage(conversationId, messageId, {
      guardOwn: false,
      hostAction: 'react',
      make: (prev) => {
        const me = this.state.currentUserId;
        const reactions = [...(prev.reactions ?? [])];
        const index = reactions.findIndex((r) => r.emoji === emoji);
        if (index < 0) {
          reactions.push({ emoji, participantIds: [me] });
        } else {
          const entry = reactions[index];
          const participantIds = entry.participantIds.includes(me)
            ? entry.participantIds.filter((id) => id !== me)
            : [...entry.participantIds, me];
          if (participantIds.length === 0) reactions.splice(index, 1);
          else reactions[index] = { emoji, participantIds };
        }
        const { reactions: _drop, ...rest } = prev;
        return reactions.length ? { ...rest, reactions } : rest;
      },
      afterEvent: 'after:react',
    });
  }

  private markRead(conversationId: string): CommandResult {
    const conversation = this.query.conversation(conversationId);
    if (!conversation) return fail('conversation-not-found');
    if (conversation.unreadCount) {
      this.replaceConversation({ ...conversation, unreadCount: 0 });
    }
    this.events.emit('after:read', { conversationId });
    return ok();
  }

  private markFailed(command: {
    conversationId: string;
    messageId: string;
    reason?: string;
  }): CommandResult {
    const previous = this.query
      .messagesOf(command.conversationId)
      .find((m) => m.id === command.messageId);
    if (!previous) return fail('message-not-found');
    const next = freezeMessage({ ...previous, status: 'failed' });
    this.putMessage(next, { bumpConversation: false });
    this.events.emit('persist:error', {
      message: next,
      ...(command.reason !== undefined ? { reason: command.reason } : {}),
    });
    return ok(next.id);
  }

  private revert(
    conversationId: string,
    message: ChatMessage,
    reason?: string,
  ): CommandResult {
    const exists = this.query
      .messagesOf(conversationId)
      .some((m) => m.id === message.id);
    if (!exists) return fail('message-not-found');
    const restored = freezeMessage(message);
    this.putMessage(restored, { bumpConversation: false });
    this.events.emit('persist:error', {
      message: restored,
      ...(reason !== undefined ? { reason } : {}),
    });
    return ok(restored.id);
  }

  private ingest(
    conversationId: string,
    incoming: ChatMessage[],
    position: 'older' | 'newer' = 'older',
  ): CommandResult {
    const current = this.query.messagesOf(conversationId);
    const known = new Set(current.map((m) => m.id));
    const fresh = incoming.filter((m) => !known.has(m.id)).map(freezeMessage);
    if (fresh.length === 0) return ok();
    const list =
      position === 'older' ? [...fresh, ...current] : [...current, ...fresh];
    this.store.set({
      messages: { ...this.state.messages, [conversationId]: list },
    });
    return ok();
  }

  private upsertConversation(conversation: Conversation): CommandResult {
    const frozen = freezeConversation(conversation);
    const rest = this.state.conversations.filter((c) => c.id !== frozen.id);
    this.store.set({ conversations: this.sorted([...rest, frozen]) });
    return ok();
  }

  private applyRemote(event: RemoteChatEvent): CommandResult {
    switch (event.type) {
      case 'message': {
        const { message } = event;
        const conversation = this.query.conversation(message.conversationId);
        if (!conversation) return fail('conversation-not-found');
        const isNew = !this.query
          .messagesOf(message.conversationId)
          .some((m) => m.id === message.id);
        this.putMessage(freezeMessage(message), { bumpConversation: true });
        if (isNew && message.authorId !== this.state.currentUserId) {
          const bumped = this.query.conversation(message.conversationId);
          if (bumped) {
            this.replaceConversation({
              ...bumped,
              unreadCount: (bumped.unreadCount ?? 0) + 1,
            });
          }
        }
        break;
      }
      case 'message-updated': {
        const previous = this.query
          .messagesOf(event.message.conversationId)
          .find((m) => m.id === event.message.id);
        if (!previous) return fail('message-not-found');
        this.putMessage(freezeMessage(event.message), { bumpConversation: false });

        // apagada ANTES de ser lida deixa de contar: lápide não é novidade
        // para ler. Se já foi lida (contador em zero) nada acontece.
        const becameTombstone = !previous.deletedAt && !!event.message.deletedAt;
        if (becameTombstone && event.message.authorId !== this.state.currentUserId) {
          const conversation = this.query.conversation(event.message.conversationId);
          if (conversation?.unreadCount) {
            this.replaceConversation({
              ...conversation,
              unreadCount: conversation.unreadCount - 1,
            });
          }
        }
        break;
      }
      case 'read': {
        const mine = this.query.messagesOf(event.conversationId);
        const upTo = mine.findIndex((m) => m.id === event.messageId);
        if (upTo < 0) return fail('message-not-found');
        const list = mine.map((m, i) =>
          i <= upTo &&
          m.authorId === this.state.currentUserId &&
          (m.status === 'sent' || m.status === 'delivered')
            ? freezeMessage({ ...m, status: 'read' })
            : m,
        );
        this.store.set({
          messages: { ...this.state.messages, [event.conversationId]: list },
        });
        break;
      }
      case 'presence': {
        const conversations = this.state.conversations.map((c) =>
          c.participants.some((p) => p.id === event.participantId)
            ? freezeConversation({
                ...c,
                participants: c.participants.map((p) =>
                  p.id === event.participantId ? { ...p, presence: event.presence } : p,
                ),
              })
            : c,
        );
        this.store.set({ conversations });
        break;
      }
      case 'typing':
        // efêmero: nada no estado — a UI consome o after:remote abaixo
        break;
    }
    this.events.emit('after:remote', event);
    return ok();
  }

  // -- governança de conversas -----------------------------------------------

  private createConversation(conversation: Conversation): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    if (this.query.conversation(conversation.id)) return fail('duplicate-id');
    const me = this.state.currentUserId;
    if (!conversation.participants.some((p) => p.id === me)) {
      return fail('creator-not-participant');
    }
    if (!this.can('create-conversation', { conversation })) return fail('forbidden-by-host');

    // criador sem papel declarado vira owner
    const participants = conversation.participants.map((p) =>
      p.id === me && !p.role ? { ...p, role: 'owner' as const } : p,
    );
    const created = freezeConversation({
      ...conversation,
      participants,
      ...(conversation.createdAt ? {} : { createdAt: this.now() }),
    });
    this.store.set({
      conversations: this.sorted([...this.state.conversations, created]),
    });
    this.events.emit('after:conversation', { change: 'create', conversation: created });
    return ok();
  }

  private archiveConversation(conversationId: string, archived: boolean): CommandResult {
    return this.mutateConversation(conversationId, 'archive-conversation', 'archive', (c) => ({
      ...c,
      archived,
    }));
  }

  /** Fixar é preferência PESSOAL: sem exigência de papel, vale para DM. */
  /**
   * Silenciar é preferência PESSOAL, igual a fixar: não exige papel e vale
   * em DM. Não mexe na ordenação nem na contagem — só marca a conversa
   * para que os canais de ALERTA a ignorem (feed de avisos, ponto da
   * paleta de tipos).
   */
  private muteConversation(conversationId: string, muted: boolean): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const previous = this.query.conversation(conversationId);
    if (!previous) return fail('conversation-not-found');
    if (!!previous.muted === muted) return ok();
    if (!this.can('mute-conversation', { conversation: previous })) {
      return fail('forbidden-by-host');
    }
    const next = freezeConversation({ ...previous, muted });
    this.store.set({
      conversations: this.sorted([
        ...this.state.conversations.filter((c) => c.id !== conversationId),
        next,
      ]),
    });
    this.events.emit('after:conversation', { change: 'mute', previous, conversation: next });
    return ok();
  }

  private pinConversation(conversationId: string, pinned: boolean): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const previous = this.query.conversation(conversationId);
    if (!previous) return fail('conversation-not-found');
    if (!!previous.pinned === pinned) return ok();
    if (pinned) {
      const count = this.state.conversations.filter((c) => c.pinned).length;
      if (count >= this.maxPinned) return fail('pin-limit');
    }
    if (!this.can('pin-conversation', { conversation: previous })) {
      return fail('forbidden-by-host');
    }
    const next = freezeConversation({ ...previous, pinned });
    this.store.set({
      conversations: this.sorted([
        ...this.state.conversations.filter((c) => c.id !== conversationId),
        next,
      ]),
    });
    this.events.emit('after:conversation', { change: 'pin', previous, conversation: next });
    return ok();
  }

  private renameConversation(conversationId: string, title: string): CommandResult {
    const trimmed = title.trim();
    if (!trimmed) return fail('empty-title');
    return this.mutateConversation(conversationId, 'rename-conversation', 'rename', (c) => ({
      ...c,
      title: trimmed,
    }));
  }

  private addParticipant(
    conversationId: string,
    participant: ChatParticipant,
  ): CommandResult {
    return this.mutateConversation(
      conversationId,
      'manage-participants',
      'participants',
      (c) => {
        if (c.participants.some((p) => p.id === participant.id)) return 'duplicate-participant';
        return { ...c, participants: [...c.participants, participant] };
      },
    );
  }

  private removeParticipant(conversationId: string, participantId: string): CommandResult {
    const me = this.state.currentUserId;
    const selfLeave = participantId === me;
    return this.mutateConversation(
      conversationId,
      'manage-participants',
      'participants',
      (c) => {
        const target = c.participants.find((p) => p.id === participantId);
        if (!target) return 'participant-not-found';
        if (target.role === 'owner') return selfLeave ? 'owner-cannot-leave' : 'cannot-remove-owner';
        return { ...c, participants: c.participants.filter((p) => p.id !== participantId) };
      },
      // sair da própria conversa dispensa papel de gestão
      { skipRoleGuard: selfLeave },
    );
  }

  private setParticipantRole(
    conversationId: string,
    participantId: string,
    role: ParticipantRole,
  ): CommandResult {
    const me = this.state.currentUserId;
    if (participantId === me) return fail('cannot-change-own-role');
    return this.mutateConversation(
      conversationId,
      'manage-participants',
      'role',
      (c) => {
        if (!c.participants.some((p) => p.id === participantId)) return 'participant-not-found';
        const participants = c.participants.map((p) => {
          if (p.id === participantId) return { ...p, role };
          // conceder owner TRANSFERE: o owner atual vira admin
          if (role === 'owner' && p.role === 'owner') return { ...p, role: 'admin' as const };
          return p;
        });
        return { ...c, participants };
      },
      { ownerOnly: true },
    );
  }

  private revertConversationCmd(command: {
    conversationId: string;
    conversation?: Conversation;
    reason?: string;
  }): CommandResult {
    const current = this.query.conversation(command.conversationId);
    if (!current) return fail('conversation-not-found');
    let reverted: Conversation | undefined;
    if (command.conversation) {
      reverted = freezeConversation(command.conversation);
      this.store.set({
        conversations: this.sorted([
          ...this.state.conversations.filter((c) => c.id !== command.conversationId),
          reverted,
        ]),
      });
    } else {
      // desfaz uma criação rejeitada: some a conversa e sua janela de mensagens
      const { [command.conversationId]: _dropped, ...messages } = this.state.messages;
      this.store.set({
        conversations: this.state.conversations.filter((c) => c.id !== command.conversationId),
        messages,
      });
    }
    this.events.emit('persist:error', {
      ...(reverted ? { conversation: reverted } : { conversation: current }),
      ...(command.reason !== undefined ? { reason: command.reason } : {}),
    });
    return ok();
  }

  /** Mutação estrutural com as guardas comuns: readOnly, dm, papel, host. */
  private mutateConversation(
    conversationId: string,
    hostAction: ChatAction,
    change: 'archive' | 'rename' | 'participants' | 'role',
    make: (previous: Conversation) => Conversation | string,
    options?: { ownerOnly?: boolean; skipRoleGuard?: boolean },
  ): CommandResult {
    if (this.state.readOnly) return fail('read-only');
    const previous = this.query.conversation(conversationId);
    if (!previous) return fail('conversation-not-found');
    if (previous.kind === 'dm') return fail('not-supported');

    if (!options?.skipRoleGuard) {
      const role = this.roleOf(previous, this.state.currentUserId);
      if (options?.ownerOnly) {
        if (role !== 'owner') return fail('owner-only');
      } else if (role !== 'owner' && role !== 'admin') {
        return fail('not-allowed');
      }
    }
    if (!this.can(hostAction, { conversation: previous })) return fail('forbidden-by-host');

    const made = make(previous);
    if (typeof made === 'string') return fail(made);
    const next = freezeConversation(made);
    this.replaceConversation(next);
    this.events.emit('after:conversation', { change, previous, conversation: next });
    return ok();
  }

  // -- helpers ----------------------------------------------------------------

  private roleOf(conversation: Conversation, userId: string) {
    return conversation.participants.find((p) => p.id === userId)?.role;
  }

  /** Veto do host: `can` ausente = permitido; só `false` explícito nega. */
  private can(
    action: ChatAction,
    context: { conversation?: Conversation; message?: ChatMessage },
  ): boolean {
    return this.host?.can?.(action, context) !== false;
  }

  /** Insere/substitui a mensagem; opcionalmente promove a conversa no topo. */
  private putMessage(
    message: ChatMessage,
    options: { bumpConversation: boolean },
  ): void {
    const current = this.query.messagesOf(message.conversationId);
    const index = current.findIndex((m) => m.id === message.id);
    const list =
      index < 0
        ? [...current, message]
        : current.map((m, i) => (i === index ? message : m));

    let conversations: Conversation[] | undefined;
    const conversation = this.query.conversation(message.conversationId);
    if (conversation) {
      const isLast =
        conversation.lastMessage?.id === message.id ||
        instant(message) >= instant(conversation.lastMessage);
      if (options.bumpConversation || isLast) {
        const rest = this.state.conversations.filter((c) => c.id !== conversation.id);
        conversations = this.sorted([
          ...rest,
          freezeConversation({ ...conversation, lastMessage: message }),
        ]);
      }
    }
    this.store.set({
      messages: { ...this.state.messages, [message.conversationId]: list },
      ...(conversations ? { conversations } : {}),
    });
  }

  private replaceConversation(conversation: Conversation): void {
    // preserva a IDENTIDADE do objeto já congelado: o binder compara por
    // referência para saber se houve mudança local mais nova (adapters
    // §fila serial). Re-congelar clonava e quebrava essa comparação.
    const frozen = Object.isFrozen(conversation) ? conversation : freezeConversation(conversation);
    this.store.set({
      conversations: this.state.conversations.map((c) =>
        c.id === frozen.id ? frozen : c,
      ),
    });
  }

  /** Fixadas primeiro; dentro de cada grupo, atividade mais recente. */
  private sorted(conversations: Conversation[]): Conversation[] {
    return [...conversations].sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return instant(b.lastMessage) - instant(a.lastMessage);
    });
  }
}

/** Cria uma sessão do motor de conversas (uma por usuário/contexto). */
export function createChat(options: CreateChatOptions): ChatEngine {
  return new ChatEngine(options);
}
