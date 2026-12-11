import { ChatMessage } from '@mosaicoo/chat/core';
import { ChatTransport, TransportEvent } from '@mosaicoo/chat/adapters';

/**
 * Transporte de DEMONSTRAÇÃO: sincroniza janelas/abas do MESMO navegador via
 * BroadcastChannel — sem servidor. Abra a segunda janela com
 * `?user=rafael` e converse consigo mesmo.
 *
 * Num host real, o mesmo contrato é implementado sobre WebSocket ou
 * SignalR (docs/backend-contract.md).
 */
export class BroadcastChatTransport implements ChatTransport {
  // ambientes sem BroadcastChannel (testes/jsdom, SSR) viram no-op
  private channel =
    typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('mosaicoo-chat-demo')
      : null;

  constructor(private readonly participantId: string) {}

  connect(onEvent: (event: TransportEvent) => void): () => void {
    const channel = this.channel;
    if (!channel) return () => {};
    const handler = (event: MessageEvent<TransportEvent>) => onEvent(event.data);
    channel.addEventListener('message', handler);
    this.post({ type: 'presence', participantId: this.participantId, presence: 'online' });
    const goodbye = () =>
      this.post({ type: 'presence', participantId: this.participantId, presence: 'offline' });
    window.addEventListener('beforeunload', goodbye);
    return () => {
      goodbye();
      window.removeEventListener('beforeunload', goodbye);
      channel.removeEventListener('message', handler);
      channel.close();
      this.channel = null;
    };
  }

  async send(message: ChatMessage): Promise<void> {
    // a outra janela recebe como mensagem remota (status entregue)
    this.post({ type: 'message', message: { ...message, status: 'delivered' } });
  }

  sendTyping(conversationId: string): void {
    this.post({ type: 'typing', conversationId, participantId: this.participantId });
  }

  private post(event: TransportEvent): void {
    this.channel?.postMessage(event);
  }
}
