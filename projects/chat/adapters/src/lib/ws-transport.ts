import { ChatTransport, TransportEvent } from './transport';

export interface WsChatTransportOptions {
  /** URL do canal (ex.: `wss://api.exemplo.com/ws`). */
  url: string;
  /**
   * Identifica ESTA aba/instância. O servidor usa para não devolver ao
   * autor o eco da própria mensagem (vai na query `client`).
   */
  clientId?: string;
  /** Participante que assina o sinal de "digitando…". */
  participantId?: string;
  /** Reconexão automática com recuo (default: liga). */
  reconnect?: boolean;
  /** WebSocket injetável (testes/ambientes sem global). */
  socketImpl?: typeof WebSocket;
}

/**
 * Transporte WebSocket de REFERÊNCIA — o par do `RestChatAdapter` para o
 * canal de tempo real (docs/backend-contract.md).
 *
 * Enquadramento: cada frame é um `TransportEvent` em JSON, do jeito que o
 * contrato descreve. Hosts cujo canal fala outro dialeto (SignalR, um
 * envelope próprio) escrevem o próprio `ChatTransport` — é uma
 * interface de 3 métodos, e essa é a intenção.
 *
 * Não implementa `send`: a ESCRITA é do adapter REST. Gravar pelos dois
 * caminhos duplicaria mensagem no servidor. Um host cujo canal é o único
 * caminho de escrita implementa `send` no seu próprio transporte.
 */
export class WsChatTransport implements ChatTransport {
  private socket: WebSocket | null = null;
  private closedByUs = false;
  private retry = 0;

  constructor(private readonly options: WsChatTransportOptions) {}

  connect(onEvent: (event: TransportEvent) => void): () => void {
    const Impl = this.options.socketImpl ?? WebSocket;
    const reconnect = this.options.reconnect ?? true;
    const url = this.options.clientId
      ? `${this.options.url}?client=${encodeURIComponent(this.options.clientId)}`
      : this.options.url;

    const open = () => {
      const socket = new Impl(url);
      this.socket = socket;

      socket.addEventListener('message', (raw: MessageEvent) => {
        try {
          onEvent(JSON.parse(String(raw.data)) as TransportEvent);
        } catch {
          /* frame inválido não pode derrubar o canal */
        }
      });
      socket.addEventListener('open', () => (this.retry = 0));
      socket.addEventListener('close', () => {
        if (this.closedByUs || !reconnect) return;
        this.retry = Math.min(this.retry + 1, 5); // recuo até 2,5s
        setTimeout(open, this.retry * 500);
      });
    };
    open();

    return () => {
      this.closedByUs = true;
      this.socket?.close();
      this.socket = null;
    };
  }

  sendTyping(conversationId: string): void {
    if (this.socket?.readyState !== 1 /* OPEN */) return;
    this.socket.send(
      JSON.stringify({
        type: 'typing',
        conversationId,
        participantId: this.options.participantId,
      }),
    );
  }
}
