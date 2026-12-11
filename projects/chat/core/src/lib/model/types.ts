/**
 * Modelo de domínio de @mosaicoo/chat — TIPOS PUROS, 100% serializáveis.
 *
 * Nada aqui carrega função, classe de framework ou referência a DOM.
 * Conversas, mensagens e participantes viajam por rede/banco sem perda.
 * Datas são ISO 8601 (string).
 *
 * Multi-tenancy NÃO é conceito do produto: a palavra "tenant" não existe
 * nesta API — o host entrega adapter/transport já contextualizados.
 */

/**
 * Os cinco tipos de conversa:
 * - `dm`            conversa direta entre duas pessoas
 * - `channel`       grupo/canal (setor, equipe), com papéis e política
 * - `support`       atendimento (participante externo ao quadro do host)
 * - `ai`            conversa com assistente (transporte com streaming)
 * - `entity-thread` thread ancorada numa entidade de negócio do host
 */
export type ConversationKind = 'dm' | 'channel' | 'support' | 'ai' | 'entity-thread';

/** Âncora de uma `entity-thread` numa entidade de negócio do host. */
export interface EntityRef {
  /** Identificador do produto/módulo dono da entidade (ex.: 'crm'). */
  product: string;
  /** Id da entidade dentro do produto (ex.: id do cartão). */
  entityId: string;
  /** Rótulo exibível opcional (ex.: título do cartão). */
  label?: string;
}

/** Papel do participante DENTRO da conversa (política, não permissão global). */
export type ParticipantRole = 'owner' | 'admin' | 'member' | 'guest';

export type PresenceState = 'online' | 'away' | 'offline';

export interface ChatParticipant {
  id: string;
  name: string;
  avatarUrl?: string;
  role?: ParticipantRole;
  presence?: PresenceState;
}

export type AttachmentKind = 'image' | 'audio' | 'video' | 'file';

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind?: AttachmentKind;
  sizeBytes?: number;
  /** URL resolvida pelo adapter do host (a lib nunca faz upload sozinha). */
  url?: string;
}

/** Reação agregada: um emoji e quem reagiu. */
export interface ChatReaction {
  emoji: string;
  participantIds: string[];
}

/**
 * Ciclo de entrega da mensagem: sending → sent → delivered → read;
 * `failed` habilita reenvio.
 */
export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface ChatMessage {
  id: string;
  conversationId: string;
  authorId: string;
  /** Texto simples (sem formatação rica). */
  text?: string;
  attachments?: ChatAttachment[];
  /** Resposta/citação: id da mensagem citada. */
  replyToId?: string;
  /** Ids dos participantes mencionados com `@` (destaque e notificação). */
  mentions?: string[];
  /** Encaminhada de outra conversa — a UI exibe a marca. */
  forwarded?: boolean;
  reactions?: ChatReaction[];
  status?: MessageStatus;
  createdAt: string;
  /** Presente = mensagem editada (a UI exibe a marca "editada"). */
  editedAt?: string;
  /**
   * Presente = mensagem apagada. O REGISTRO permanece (auditoria); a UI troca
   * o corpo por tombstone.
   */
  deletedAt?: string;
  /** Extensão opaca do host — a lib transporta, nunca interpreta. */
  meta?: Record<string, unknown>;
}

export interface Conversation {
  id: string;
  kind: ConversationKind;
  /** Título de canal/grupo; DMs derivam o título do outro participante. */
  title?: string;
  participants: ChatParticipant[];
  /** Obrigatória quando `kind === 'entity-thread'`. */
  entityRef?: EntityRef;
  unreadCount?: number;
  /** Última mensagem, para a lista de conversas (preview + ordenação). */
  lastMessage?: ChatMessage;
  createdAt?: string;
  archived?: boolean;
  /** Fixada no topo da lista (preferência do usuário; limite configurável
   * em `CreateChatOptions.maxPinned`, default 3). */
  pinned?: boolean;
  /** Canal somente-leitura para membros (avisos da coordenação). */
  broadcast?: boolean;
  /**
   * Silenciada: preferência PESSOAL (como `pinned`). Silenciar suprime o
   * ALERTA — aviso no sino, notificação do SO, ponto na paleta de tipos —,
   * nunca o fato: a contagem de não-lidas continua na lista. Quem silencia
   * está dizendo "não me interrompa", não "esconda o que chegou".
   */
  muted?: boolean;
  /** Extensão opaca do host — a lib transporta, nunca interpreta. */
  meta?: Record<string, unknown>;
}

/** Evento cancelável dos hooks before:*. */
export interface CancelableEvent<T> {
  readonly data: T;
  readonly canceled: boolean;
  readonly reason: string | undefined;
  cancel(reason?: string): void;
}

/** Ações que o host pode vetar via `ChatHostContext.can`. */
export type ChatAction =
  | 'send'
  | 'edit'
  | 'delete'
  | 'react'
  | 'create-conversation'
  | 'archive-conversation'
  | 'rename-conversation'
  | 'pin-conversation'
  | 'mute-conversation'
  | 'manage-participants';

/**
 * Contexto do HOST: permissões adicionais e locale. A política ESTRUTURAL
 * do core (papéis, broadcast, autor, arquivada) roda antes — o host só
 * RESTRINGE, nunca amplia. Sem noção de tenant.
 */
export interface ChatHostContext {
  can?(
    action: ChatAction,
    context: { conversation?: Conversation; message?: ChatMessage },
  ): boolean;
  locale?: string;
}
