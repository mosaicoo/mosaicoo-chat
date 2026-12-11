import { describe, expect, it, vi } from 'vitest';

import { ChatMessage, Conversation, createChat } from '@mosaicoo/chat/core';

import { bindTransport } from './bind-transport';
import { ChatTransport, TransportEvent } from './transport';

const conversation: Conversation = {
  id: 'c1',
  kind: 'dm',
  participants: [
    { id: 'me', name: 'Eu' },
    { id: 'ana', name: 'Ana', presence: 'offline' },
  ],
};

const remote = (id: string, text: string): ChatMessage => ({
  id,
  conversationId: 'c1',
  authorId: 'ana',
  text,
  createdAt: '2026-08-10T10:00:00Z',
});

/** Transporte de teste: expõe o push do "servidor" e grava envios. */
function makeTransport(options?: { canSend?: boolean }) {
  let push: ((event: TransportEvent) => void) | null = null;
  const sent: ChatMessage[] = [];
  const disconnect = vi.fn(() => {
    push = null;
  });
  const transport: ChatTransport = {
    connect(onEvent) {
      push = onEvent;
      return disconnect;
    },
    ...(options?.canSend === false
      ? {}
      : {
          send: async (message: ChatMessage) => {
            sent.push(message);
          },
        }),
  };
  return { transport, sent, disconnect, push: (e: TransportEvent) => push?.(e) };
}

function makeEngine() {
  return createChat({ currentUserId: 'me', conversations: [conversation] });
}

describe('bindTransport', () => {
  it('message/presence/read do servidor entram no motor', () => {
    const engine = makeEngine();
    const { transport, push } = makeTransport();
    bindTransport(engine, transport);

    push({ type: 'message', message: remote('r1', 'oi!') });
    expect(engine.query.messagesOf('c1')).toHaveLength(1);
    expect(engine.query.conversation('c1')?.unreadCount).toBe(1);

    push({ type: 'presence', participantId: 'ana', presence: 'online' });
    expect(
      engine.query.conversation('c1')?.participants.find((p) => p.id === 'ana')?.presence,
    ).toBe('online');

    engine.execute({ type: 'send', conversationId: 'c1', text: 'minha', id: 'm1' });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message-updated', message: { ...engine.query.messagesOf('c1').at(-1)!, status: 'sent' } },
    });
    push({ type: 'read', conversationId: 'c1', participantId: 'ana', messageId: 'm1' });
    expect(engine.query.messagesOf('c1').find((m) => m.id === 'm1')?.status).toBe('read');
  });

  it('typing vira after:remote sem tocar o estado', () => {
    const engine = makeEngine();
    const { transport, push } = makeTransport();
    bindTransport(engine, transport);
    const seen = vi.fn();
    engine.on('after:remote', seen);
    const before = engine.state;

    push({ type: 'typing', conversationId: 'c1', participantId: 'ana' });
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'typing', participantId: 'ana' }),
    );
    expect(engine.state.messages).toBe(before.messages);
  });

  it('delta acumula sobre o shell e finaliza com done', () => {
    const engine = makeEngine();
    const { transport, push } = makeTransport();
    bindTransport(engine, transport);

    // fatia sem shell é descartada
    push({ type: 'delta', delta: { conversationId: 'c1', messageId: 'ia-1', text: 'perdida', done: false } });
    expect(engine.query.messagesOf('c1')).toHaveLength(0);

    push({ type: 'message', message: { ...remote('ia-1', ''), status: 'sending' } });
    push({ type: 'delta', delta: { conversationId: 'c1', messageId: 'ia-1', text: 'Olá, ', done: false } });
    push({ type: 'delta', delta: { conversationId: 'c1', messageId: 'ia-1', text: 'mundo!', done: true } });

    const streamed = engine.query.messagesOf('c1').find((m) => m.id === 'ia-1')!;
    expect(streamed.text).toBe('Olá, mundo!');
    expect(streamed.status).toBe('sent');
  });

  it('after:send local sai pelo canal quando o transporte envia', () => {
    const engine = makeEngine();
    const { transport, sent } = makeTransport();
    bindTransport(engine, transport);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'vai pelo canal' });
    expect(sent).toHaveLength(1);
    expect(sent[0].text).toBe('vai pelo canal');
  });

  it('falha no envio pelo canal chama onSendError (e não vira unhandled)', async () => {
    const engine = makeEngine();
    const onSendError = vi.fn();
    const transport: ChatTransport = {
      connect: () => () => {},
      send: async () => {
        throw new Error('socket fechado');
      },
    };
    bindTransport(engine, transport, { onSendError });

    engine.execute({ type: 'send', conversationId: 'c1', text: 'vai falhar' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSendError).toHaveBeenCalledTimes(1);
    const [error, message] = onSendError.mock.calls[0];
    expect(String(error)).toContain('socket fechado');
    expect(message.text).toBe('vai falhar');
    // fan-out falhou, mas a mensagem NÃO é responsabilidade do transporte:
    // quem persiste é o adapter — o binder não marca failed sozinho
    expect(engine.query.messagesOf('c1').at(-1)!.status).toBe('sending');
  });

  it('sem onSendError a falha é reportada no console (nunca silenciosa)', async () => {
    const engine = makeEngine();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const transport: ChatTransport = {
      connect: () => () => {},
      send: async () => {
        throw new Error('offline');
      },
    };
    bindTransport(engine, transport);

    engine.execute({ type: 'send', conversationId: 'c1', text: 'x' });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('unbind desconecta e para de enviar', () => {
    const engine = makeEngine();
    const { transport, sent, disconnect } = makeTransport();
    const unbind = bindTransport(engine, transport);
    unbind();
    expect(disconnect).toHaveBeenCalled();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'depois do unbind' });
    expect(sent).toHaveLength(0);
  });
});
