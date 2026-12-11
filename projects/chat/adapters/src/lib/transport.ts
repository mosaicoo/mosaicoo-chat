import { ChatMessage, Conversation, PresenceState } from '@mosaicoo/chat/core';

/**
 * Contrato de TEMPO REAL (docs/architecture.md) — a decisão de
 * transporte é do HOST, não do produto: WebSocket, SignalR ou qualquer
 * outro canal viram implementações deste contrato, escolhidas
 * por caso de uso (conversas `ai` tendem a exigir streaming de tokens, que
 * entra como `MessageDelta`).
 */

/** Eventos que o servidor empurra para o cliente. */
export type TransportEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'message-updated'; message: ChatMessage }
  /**
   * Conversa nova ou alterada no servidor: atendimento aberto por um
   * visitante, canal criado por outro usuário, renomeado, arquivado,
   * participantes/papéis mudados. Sem isso, mudança estrutural feita por
   * terceiros só apareceria no próximo carregamento.
   */
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'delta'; delta: MessageDelta }
  | { type: 'typing'; conversationId: string; participantId: string }
  | { type: 'presence'; participantId: string; presence: PresenceState }
  | { type: 'read'; conversationId: string; participantId: string; messageId: string };

/** Fatia incremental de uma mensagem em streaming (respostas de IA). */
export interface MessageDelta {
  conversationId: string;
  messageId: string;
  /** Texto acumulável (append) desta fatia. */
  text: string;
  /** true na última fatia — a mensagem está completa. */
  done: boolean;
}

export interface ChatTransport {
  /** Abre o canal e entrega eventos do servidor; retorna o desligamento. */
  connect(onEvent: (event: TransportEvent) => void): () => void;

  /** Envia uma mensagem pelo canal (quando o transporte também envia). */
  send?(message: ChatMessage): Promise<void>;

  /** Sinaliza "digitando…" na conversa. */
  sendTyping?(conversationId: string): void;
}
