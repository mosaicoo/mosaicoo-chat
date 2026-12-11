import { ChatEngine } from '@mosaicoo/chat/core';

/**
 * Assistente de DEMONSTRAÇÃO: responde na conversa `ai` com STREAMING real
 * de fatias — o mesmo formato `delta` que o gateway LLM do host produz
 * (shell `message` primeiro, fatias depois). Aqui as fatias entram direto
 * no motor via `applyRemote` (`message-updated` acumulando), sem servidor.
 *
 * Determinístico de propósito (demo/E2E); num host real, este papel é do
 * back-end.
 */
export class DemoAssistant {
  private readonly off: () => void;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private counter = 0;

  constructor(
    private readonly engine: ChatEngine,
    private readonly conversationId: string,
    private readonly assistantId: string,
    /** Só responde ao usuário LOCAL (a outra janela tem o próprio assistente). */
    private readonly localUserId: string,
  ) {
    this.off = engine.on('after:send', (message) => {
      if (message.conversationId !== conversationId) return;
      if (message.authorId !== localUserId) return;
      this.respond(message.text ?? '');
    });
  }

  destroy(): void {
    this.off();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers = [];
  }

  private respond(userText: string): void {
    const id = `ai-${++this.counter}-${Date.now().toString(36)}`;
    const reply =
      `Entendi: "${userText.slice(0, 120)}".\n\n` +
      'Sou o assistente de demonstração do @mosaicoo/chat — esta resposta ' +
      'chega por STREAMING, fatia a fatia, exatamente como o contrato ' +
      '`delta` do transporte (docs/backend-contract.md). No produto real, quem me produz ' +
      'é o gateway LLM do host; eu posso resumir conversas, achar mensagens ' +
      'e responder sobre o seu negócio.';
    const words = reply.split(' ');

    // digitando… e depois o shell vazio da mensagem
    this.at(350, () =>
      this.engine.execute({
        type: 'applyRemote',
        event: {
          type: 'typing',
          conversationId: this.conversationId,
          participantId: this.assistantId,
        },
      }),
    );
    this.at(900, () =>
      this.engine.execute({
        type: 'applyRemote',
        event: {
          type: 'message',
          message: {
            id,
            conversationId: this.conversationId,
            authorId: this.assistantId,
            text: '',
            status: 'sent',
            createdAt: new Date().toISOString(),
          },
        },
      }),
    );

    // fatias: ~4 palavras a cada 70ms sobre o shell
    let text = '';
    words.forEach((_, index) => {
      if (index % 4 !== 0) return;
      const chunk = words.slice(index, index + 4).join(' ');
      this.at(1000 + (index / 4) * 70, () => {
        text = text ? `${text} ${chunk}` : chunk;
        this.engine.execute({
          type: 'applyRemote',
          event: {
            type: 'message-updated',
            message: {
              id,
              conversationId: this.conversationId,
              authorId: this.assistantId,
              text,
              status: 'sent',
              createdAt: new Date().toISOString(),
            },
          },
        });
      });
    });
  }

  private at(ms: number, run: () => void): void {
    this.timers.push(setTimeout(run, ms));
  }
}
