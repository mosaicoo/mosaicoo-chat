import { describe, expect, it, vi } from 'vitest';

import { ChatMessage, Conversation, createChat } from '@mosaicoo/chat/core';

import { bindAdapter, loadHistory } from './bind-adapter';
import { ChatDataAdapter } from './data-adapter';
import { MemoryChatAdapter } from './memory-adapter';

const conversation: Conversation = {
  id: 'c1',
  kind: 'dm',
  participants: [
    { id: 'me', name: 'Eu' },
    { id: 'ana', name: 'Ana' },
  ],
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeEngine() {
  let tick = 0;
  return createChat({
    currentUserId: 'me',
    conversations: [conversation],
    now: () => `2026-08-09T12:00:0${tick++}.000Z`,
    newId: () => `gen-${tick}`,
  });
}

describe('bindAdapter — fluxo otimista', () => {
  it('send: aplica local na hora e confirma com a versão canônica (sent)', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    bindAdapter(engine, adapter);

    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    expect(engine.query.messagesOf('c1')[0].status).toBe('sending'); // otimista

    await flush();
    expect(engine.query.messagesOf('c1')[0].status).toBe('sent'); // confirmada
    expect((await adapter.loadMessages('c1')).messages).toHaveLength(1); // persistiu
  });

  it('send rejeitado: mensagem vira failed e persist:error é emitido', async () => {
    const engine = makeEngine();
    const broken: ChatDataAdapter = {
      load: async () => ({ conversations: [] }),
      loadMessages: async () => ({ messages: [], hasMore: false }),
      append: async () => {
        throw new Error('HTTP 500');
      },
      patch: async (m) => m,
    };
    const errors = vi.fn();
    engine.on('persist:error', errors);
    bindAdapter(engine, broken);

    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();

    expect(engine.query.messagesOf('c1')[0].status).toBe('failed');
    expect(errors).toHaveBeenCalledWith(
      expect.objectContaining({ reason: expect.stringContaining('HTTP 500') }),
    );
  });

  it('edit rejeitado: REVERTE para a versão anterior', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    bindAdapter(engine, adapter);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'original', id: 'm1' });
    await flush(); // envio confirmado

    const rejecting = vi.spyOn(adapter, 'patch').mockRejectedValue(new Error('conflito'));
    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'editada' });
    expect(engine.query.messagesOf('c1')[0].text).toBe('editada'); // otimista

    await flush();
    expect(engine.query.messagesOf('c1')[0].text).toBe('original'); // rollback
    rejecting.mockRestore();
  });

  it('react persiste via patch (canônica volta aplicada)', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    bindAdapter(engine, adapter);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();

    engine.execute({ type: 'react', conversationId: 'c1', messageId: 'm1', emoji: '👍' });
    await flush();
    const persisted = (await adapter.loadMessages('c1')).messages[0];
    expect(persisted.reactions).toEqual([{ emoji: '👍', participantIds: ['me'] }]);
  });

  it('canônica ATRASADA não desfaz edição feita durante o envio', async () => {
    const engine = makeEngine();
    let resolveAppend: (m: ChatMessage) => void = () => {};
    const slow: ChatDataAdapter = {
      load: async () => ({ conversations: [] }),
      loadMessages: async () => ({ messages: [], hasMore: false }),
      append: (m) =>
        new Promise<ChatMessage>((resolve) => {
          resolveAppend = () => resolve({ ...m }); // servidor viu o texto ORIGINAL
        }),
      patch: async (m) => m,
    };
    bindAdapter(engine, slow);

    engine.execute({ type: 'send', conversationId: 'c1', text: 'original', id: 'm1' });
    await flush();
    // usuário edita ANTES do append responder
    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'editada' });
    resolveAppend({} as ChatMessage);
    await flush();

    const message = engine.query.messagesOf('c1')[0];
    expect(message.text).toBe('editada'); // conteúdo local preservado
    expect(message.status).toBe('sent'); // status do servidor aceito
  });

  it('patches fora de ordem: a fila serial preserva a ÚLTIMA edição', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    bindAdapter(engine, adapter);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'v0', id: 'm1' });
    await flush();

    // primeira resposta demora mais que a segunda (inversão clássica)
    const delays = [30, 0];
    const patch = vi
      .spyOn(adapter, 'patch')
      .mockImplementation(
        (m) => new Promise((resolve) => setTimeout(() => resolve({ ...m }), delays.shift() ?? 0)),
      );

    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'v1' });
    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'v2' });
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(engine.query.messagesOf('c1')[0].text).toBe('v2');
    patch.mockRestore();
  });

  it('falha de patch NÃO apaga uma edição mais nova do usuário', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    bindAdapter(engine, adapter);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'original', id: 'm1' });
    await flush();

    const patch = vi
      .spyOn(adapter, 'patch')
      .mockImplementationOnce(
        () => new Promise((_, reject) => setTimeout(() => reject(new Error('conflito')), 20)),
      )
      .mockImplementation(async (m) => m);

    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'v1' });
    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'v2 (mais nova)' });
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(engine.query.messagesOf('c1')[0].text).toBe('v2 (mais nova)');
    patch.mockRestore();
  });

  it('markRead: informa o servidor até QUAL mensagem foi lida', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    const markRead = vi.spyOn(adapter, 'markRead');
    bindAdapter(engine, adapter);

    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message',
        message: {
          id: 'r1',
          conversationId: 'c1',
          authorId: 'ana',
          text: 'oi',
          createdAt: '2026-08-11T10:00:00Z',
        },
      },
    });
    engine.execute({ type: 'markRead', conversationId: 'c1' });
    await flush();

    expect(markRead).toHaveBeenCalledWith('c1', 'r1');
    expect(adapter.lastReadOf('c1')).toBe('r1');
  });

  it('reabrir sem novidade NÃO gera requisição', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    // o spy vem ANTES do bind: o binder captura o método uma única vez
    const markRead = vi.spyOn(adapter, 'markRead');
    bindAdapter(engine, adapter);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();

    engine.execute({ type: 'markRead', conversationId: 'c1' });
    engine.execute({ type: 'markRead', conversationId: 'c1' }); // reabriu
    engine.execute({ type: 'markRead', conversationId: 'c1' }); // e de novo
    await flush();

    expect(markRead).toHaveBeenCalledTimes(1); // o painel abre a cada troca
  });

  it('recibo rejeitado avisa e a próxima leitura TENTA DE NOVO', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    const onReadError = vi.fn();
    const falhando = vi.spyOn(adapter, 'markRead').mockRejectedValueOnce(new Error('offline'));
    bindAdapter(engine, adapter, { onReadError });
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();

    engine.execute({ type: 'markRead', conversationId: 'c1' });
    await flush();
    expect(onReadError).toHaveBeenCalledTimes(1);
    expect(String(onReadError.mock.calls[0][0])).toContain('offline');
    expect(onReadError.mock.calls[0][1]).toBe('c1');

    // sem novidade nenhuma, mas o recibo anterior falhou: reenvia
    engine.execute({ type: 'markRead', conversationId: 'c1' });
    await flush();
    expect(falhando).toHaveBeenCalledTimes(2);
  });

  it('sem a capability markRead nada acontece (nem erro)', async () => {
    const engine = makeEngine();
    const semRecibo: ChatDataAdapter = {
      load: async () => ({ conversations: [] }),
      loadMessages: async () => ({ messages: [], hasMore: false }),
      append: async (m) => m,
      patch: async (m) => m,
    };
    bindAdapter(engine, semRecibo);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();
    expect(() => engine.execute({ type: 'markRead', conversationId: 'c1' })).not.toThrow();
  });

  it('unbind desliga a persistência', async () => {
    const engine = makeEngine();
    const adapter = new MemoryChatAdapter({ conversations: [conversation] });
    const unbind = bindAdapter(engine, adapter);
    unbind();

    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    await flush();
    expect((await adapter.loadMessages('c1')).messages).toHaveLength(0);
    expect(engine.query.messagesOf('c1')[0].status).toBe('sending'); // nunca confirmada
  });
});

describe('bindAdapter — governança (F3)', () => {
  const owned: Conversation = {
    id: 'c1',
    kind: 'channel',
    title: 'Canal',
    participants: [{ id: 'me', name: 'Eu', role: 'owner' }],
  };

  it('mudança estrutural persiste via saveConversation', async () => {
    const engine = createChat({ currentUserId: 'me', conversations: [owned] });
    const adapter = new MemoryChatAdapter({ conversations: [owned] });
    bindAdapter(engine, adapter);

    engine.execute({ type: 'renameConversation', conversationId: 'c1', title: 'Renomeado' });
    await flush();
    expect((await adapter.load()).conversations[0].title).toBe('Renomeado');
  });

  it('rejeição REVERTE: rename volta ao anterior, criação some', async () => {
    const engine = createChat({ currentUserId: 'me', conversations: [owned] });
    const adapter = new MemoryChatAdapter({ conversations: [owned] });
    const rejecting = vi
      .spyOn(adapter, 'saveConversation')
      .mockRejectedValue(new Error('HTTP 500'));
    const errors = vi.fn();
    engine.on('persist:error', errors);
    bindAdapter(engine, adapter);

    engine.execute({ type: 'renameConversation', conversationId: 'c1', title: 'Novo nome' });
    expect(engine.query.conversation('c1')?.title).toBe('Novo nome'); // otimista
    await flush();
    expect(engine.query.conversation('c1')?.title).toBe('Canal'); // rollback

    engine.execute({
      type: 'createConversation',
      conversation: { id: 'nova', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] },
    });
    await flush();
    expect(engine.query.conversation('nova')).toBeUndefined(); // criação desfeita
    expect(errors).toHaveBeenCalledTimes(2);
    rejecting.mockRestore();
  });

  it('adapter sem a capability não quebra (conversa fica só na sessão)', async () => {
    const engine = createChat({ currentUserId: 'me', conversations: [owned] });
    const minimal: ChatDataAdapter = {
      load: async () => ({ conversations: [] }),
      loadMessages: async () => ({ messages: [], hasMore: false }),
      append: async (m) => m,
      patch: async (m) => m,
    };
    bindAdapter(engine, minimal);
    engine.execute({ type: 'renameConversation', conversationId: 'c1', title: 'Só local' });
    await flush();
    expect(engine.query.conversation('c1')?.title).toBe('Só local');
  });
});

describe('loadHistory', () => {
  it('ingere a página como histórico mais antigo e propaga hasMore', async () => {
    const older = (id: string): ChatMessage => ({
      id,
      conversationId: 'c1',
      authorId: 'ana',
      text: id,
      createdAt: '2026-08-01T00:00:00Z',
    });
    const adapter = new MemoryChatAdapter({
      conversations: [conversation],
      messages: [older('a'), older('b'), older('c')],
    });
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'recente', id: 'z' });

    const { hasMore } = await loadHistory(engine, adapter, 'c1', { limit: 2 });
    expect(hasMore).toBe(true);
    expect(engine.query.messagesOf('c1').map((m) => m.id)).toEqual(['b', 'c', 'z']);
  });
});
