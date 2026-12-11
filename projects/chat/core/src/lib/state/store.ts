import { ChatMessage, Conversation } from '../model/types';

/**
 * Estado da sessão de chat — snapshot IMUTÁVEL por instância (higiene de
 * instância, docs/architecture.md): nada de estado de módulo; cada
 * mudança produz um snapshot novo e congelado.
 */
export interface ChatState {
  readonly currentUserId: string;
  readonly readOnly: boolean;
  /** Ordenadas por atividade (mensagem mais recente primeiro). */
  readonly conversations: readonly Conversation[];
  /** Janela carregada de mensagens por conversa, em ordem cronológica. */
  readonly messages: Readonly<Record<string, readonly ChatMessage[]>>;
}

export function freezeMessage(message: ChatMessage): ChatMessage {
  return Object.freeze({ ...message });
}

export function freezeConversation(conversation: Conversation): Conversation {
  return Object.freeze({
    ...conversation,
    participants: Object.freeze([...conversation.participants]) as never,
  });
}

function freezeState(state: ChatState): ChatState {
  Object.freeze(state.conversations);
  for (const list of Object.values(state.messages)) Object.freeze(list);
  Object.freeze(state.messages);
  return Object.freeze(state);
}

export class ChatStore {
  private current: ChatState;
  private listeners = new Set<(state: ChatState) => void>();

  constructor(initial: {
    currentUserId: string;
    readOnly: boolean;
    conversations: Conversation[];
    messages: Record<string, ChatMessage[]>;
  }) {
    const messages: Record<string, readonly ChatMessage[]> = {};
    for (const [id, list] of Object.entries(initial.messages)) {
      messages[id] = list.map(freezeMessage);
    }
    this.current = freezeState({
      currentUserId: initial.currentUserId,
      readOnly: initial.readOnly,
      conversations: initial.conversations.map(freezeConversation),
      messages,
    });
  }

  get state(): ChatState {
    return this.current;
  }

  /** Aplica um patch parcial e notifica os inscritos com o novo snapshot. */
  set(patch: Partial<ChatState>): ChatState {
    this.current = freezeState({ ...this.current, ...patch });
    for (const listener of [...this.listeners]) listener(this.current);
    return this.current;
  }

  subscribe(listener: (state: ChatState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  clear(): void {
    this.listeners.clear();
  }
}
