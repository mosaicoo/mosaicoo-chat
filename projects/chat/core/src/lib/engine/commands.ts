import {
  ChatAttachment,
  ChatMessage,
  ChatParticipant,
  Conversation,
  ParticipantRole,
  PresenceState,
} from '../model/types';

/**
 * Comandos do motor de conversas — o ÚNICO caminho de mutação do estado.
 * Tudo serializável; a UI e os binders de adapter falam exclusivamente por
 * `engine.execute(command)`.
 */
export type ChatCommand =
  | SendCommand
  | ResendCommand
  | EditCommand
  | DeleteCommand
  | ReactCommand
  | MarkReadCommand
  | MarkFailedCommand
  | RevertCommand
  | IngestCommand
  | UpsertConversationCommand
  | ApplyRemoteCommand
  | CreateConversationCommand
  | ArchiveConversationCommand
  | RenameConversationCommand
  | PinConversationCommand
  | MuteConversationCommand
  | AddParticipantCommand
  | RemoveParticipantCommand
  | SetParticipantRoleCommand
  | RevertConversationCommand;

/** Envia mensagem do usuário corrente (fluxo otimista: nasce `sending`). */
export interface SendCommand {
  type: 'send';
  conversationId: string;
  text?: string;
  attachments?: ChatAttachment[];
  replyToId?: string;
  /** Ids dos participantes mencionados com `@`. */
  mentions?: string[];
  /** Marca de encaminhada — conteúdo copiado de outra conversa. */
  forwarded?: boolean;
  /** Overrides para testes/reenvio; por padrão o engine gera. */
  id?: string;
  createdAt?: string;
}

/** Tenta de novo uma mensagem `failed`: volta a `sending` e re-emite
 * `after:send` — o binder de adapter persiste outra vez (mesmo id). */
export interface ResendCommand {
  type: 'resend';
  conversationId: string;
  messageId: string;
}

export interface EditCommand {
  type: 'edit';
  conversationId: string;
  messageId: string;
  text: string;
}

/** Apagar é TOMBSTONE (`deletedAt`) — o registro permanece (auditoria). */
export interface DeleteCommand {
  type: 'delete';
  conversationId: string;
  messageId: string;
}

/** Alterna a reação do usuário corrente no emoji dado. */
export interface ReactCommand {
  type: 'react';
  conversationId: string;
  messageId: string;
  emoji: string;
}

/** O usuário corrente leu a conversa: zera `unreadCount`. */
export interface MarkReadCommand {
  type: 'markRead';
  conversationId: string;
}

/** Persistência rejeitou um envio: a mensagem vira `failed` (reenvio na UI). */
export interface MarkFailedCommand {
  type: 'markFailed';
  conversationId: string;
  messageId: string;
  reason?: string;
}

/** Rollback otimista: restaura a versão anterior de uma mensagem. */
export interface RevertCommand {
  type: 'revert';
  conversationId: string;
  message: ChatMessage;
  reason?: string;
}

/** Entrada de histórico paginado vindo do adapter (não mexe em não-lidas). */
export interface IngestCommand {
  type: 'ingest';
  conversationId: string;
  messages: ChatMessage[];
  /** 'older' = antes da janela atual (paginação); 'newer' = ao final. */
  position?: 'older' | 'newer';
}

export interface UpsertConversationCommand {
  type: 'upsertConversation';
  conversation: Conversation;
}

/**
 * Evento vindo do servidor (transporte) — não dispara persistência.
 * `message` novo de outro autor incrementa não-lidas; ids repetidos são
 * idempotentes (substituem).
 */
export interface ApplyRemoteCommand {
  type: 'applyRemote';
  event: RemoteChatEvent;
}

export type RemoteChatEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'message-updated'; message: ChatMessage }
  | {
      /** Recibo: `participantId` leu até `messageId` — ✓✓ nas minhas. */
      type: 'read';
      conversationId: string;
      participantId: string;
      messageId: string;
    }
  | {
      /** Presença mudou — propaga ao participante em TODAS as conversas. */
      type: 'presence';
      participantId: string;
      presence: PresenceState;
    }
  | {
      /** Efêmero: NÃO entra no estado — a UI consome via `after:remote`
       * e expira o indicador sozinha. */
      type: 'typing';
      conversationId: string;
      participantId: string;
    };

// -- governança de conversas -------------------------------------------------

/** Cria uma conversa; o criador precisa estar entre os participantes e,
 * sem papel declarado, vira `owner`. */
export interface CreateConversationCommand {
  type: 'createConversation';
  conversation: Conversation;
}

/** Arquiva/desarquiva (owner/admin). Arquivada recusa send/edit/react. */
export interface ArchiveConversationCommand {
  type: 'archiveConversation';
  conversationId: string;
  archived: boolean;
}

export interface RenameConversationCommand {
  type: 'renameConversation';
  conversationId: string;
  title: string;
}

/** Fixa/desafixa no topo da lista (preferência PESSOAL: sem papel exigido,
 * vale até para DM; respeita o limite `maxPinned` — erro 'pin-limit'). */
export interface PinConversationCommand {
  type: 'pinConversation';
  conversationId: string;
  pinned: boolean;
}

/** Silencia/dessilencia (preferência PESSOAL: sem papel exigido, vale para
 * DM — suprime alerta, não a contagem). */
export interface MuteConversationCommand {
  type: 'muteConversation';
  conversationId: string;
  muted: boolean;
}

export interface AddParticipantCommand {
  type: 'addParticipant';
  conversationId: string;
  participant: ChatParticipant;
}

/** Owner/admin removem terceiros; qualquer membro sai de si próprio
 * (self-leave) — exceto o owner, que precisa transferir antes. */
export interface RemoveParticipantCommand {
  type: 'removeParticipant';
  conversationId: string;
  participantId: string;
}

/** Só o owner muda papéis; conceder `owner` TRANSFERE (o atual vira admin). */
export interface SetParticipantRoleCommand {
  type: 'setParticipantRole';
  conversationId: string;
  participantId: string;
  role: ParticipantRole;
}

/** Rollback otimista de conversa: restaura a anterior ou, sem `conversation`,
 * remove (desfaz uma criação rejeitada pela persistência). */
export interface RevertConversationCommand {
  type: 'revertConversation';
  conversationId: string;
  conversation?: Conversation;
  reason?: string;
}

export interface CommandResult {
  ok: boolean;
  /** Motivo estável do fracasso (ex.: 'read-only', 'not-author'). */
  error?: string;
  /** Id da mensagem afetada, quando houver (send devolve o id gerado). */
  messageId?: string;
}
