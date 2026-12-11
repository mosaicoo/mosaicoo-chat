import { ChatEngine, ChatMessage } from '@mosaicoo/chat/core';

import { ChatTransport, TransportEvent } from './transport';

export interface BindTransportOptions {
  /**
   * Falha ao enviar pelo canal de tempo real.
   *
   * NÃO marcamos a mensagem como `failed` por conta própria: com um adapter
   * ligado ela já persistiu — quem falhou foi o fan-out, não a mensagem.
   * O host decide (avisar, refazer a conexão ou, em setup só-transporte,
   * `engine.execute({ type: 'markFailed', … })`).
   *
   * Default: `console.error` — silenciar falha de rede é pior que ruído.
   */
  onSendError?: (error: unknown, message: ChatMessage) => void;
}

/**
 * Liga o motor ao canal de TEMPO REAL: eventos do servidor viram
 * `applyRemote` (idempotentes, sem persistência); envios locais saem pelo
 * canal quando o transporte também envia (`transport.send`).
 *
 * Streaming (`delta`): o servidor manda primeiro o `message` shell e depois
 * as fatias — aqui elas são acumuladas e aplicadas como `message-updated`;
 * fatia sem shell conhecido é descartada.
 *
 * Retorna o desligamento (para o destroy do host).
 */
export function bindTransport(
  engine: ChatEngine,
  transport: ChatTransport,
  options?: BindTransportOptions,
): () => void {
  const streams = new Map<string, string>(); // messageId → texto acumulado

  const disconnect = transport.connect((event: TransportEvent) => {
    switch (event.type) {
      case 'message':
        engine.execute({
          type: 'applyRemote',
          event: { type: 'message', message: event.message },
        });
        break;
      case 'message-updated':
        engine.execute({
          type: 'applyRemote',
          event: { type: 'message-updated', message: event.message },
        });
        break;
      case 'conversation':
        // `upsertConversation` NÃO emite `after:conversation` — ingestão
        // vinda do servidor não pode disparar persistência de volta
        engine.execute({ type: 'upsertConversation', conversation: event.conversation });
        break;
      case 'read':
        engine.execute({
          type: 'applyRemote',
          event: {
            type: 'read',
            conversationId: event.conversationId,
            participantId: event.participantId,
            messageId: event.messageId,
          },
        });
        break;
      case 'presence':
        engine.execute({
          type: 'applyRemote',
          event: {
            type: 'presence',
            participantId: event.participantId,
            presence: event.presence,
          },
        });
        break;
      case 'typing':
        engine.execute({
          type: 'applyRemote',
          event: {
            type: 'typing',
            conversationId: event.conversationId,
            participantId: event.participantId,
          },
        });
        break;
      case 'delta': {
        const { delta } = event;
        const shell = engine.query
          .messagesOf(delta.conversationId)
          .find((m) => m.id === delta.messageId);
        if (!shell) break; // fatia sem shell: descarta (contrato docs/backend-contract.md)
        const text = (streams.get(delta.messageId) ?? shell.text ?? '') + delta.text;
        streams.set(delta.messageId, text);
        engine.execute({
          type: 'applyRemote',
          event: {
            type: 'message-updated',
            message: { ...shell, text, ...(delta.done ? { status: 'sent' as const } : {}) },
          },
        });
        if (delta.done) streams.delete(delta.messageId);
        break;
      }
    }
  });

  // saída: envios locais também trafegam pelo canal (quando ele envia)
  const onSendError =
    options?.onSendError ??
    ((error: unknown) => console.error('[mosaicoo/chat] falha ao enviar pelo transporte', error));
  const offSend = transport.send
    ? engine.on('after:send', (message) => {
        // rejeição aqui NÃO pode virar unhandled rejection nem sumir
        void transport.send?.(message).catch((error: unknown) => onSendError(error, message));
      })
    : undefined;

  return () => {
    offSend?.();
    disconnect();
  };
}
