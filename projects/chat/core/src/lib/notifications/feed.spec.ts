import { describe, expect, it, vi } from 'vitest';

import { createChat } from '../engine/engine';
import { ChatMessage, Conversation } from '../model/types';
import { createNotificationFeed } from './feed';

const group: Conversation = {
  id: 'c1',
  kind: 'channel',
  title: 'Financeiro',
  participants: [
    { id: 'me', name: 'Eu', role: 'member' },
    { id: 'ana', name: 'Ana Prado', role: 'admin' },
  ],
};

const dm: Conversation = {
  id: 'd1',
  kind: 'dm',
  participants: [
    { id: 'me', name: 'Eu' },
    { id: 'ana', name: 'Ana Prado' },
  ],
};

const remote = (id: string, extra?: Partial<ChatMessage>): ChatMessage => ({
  id,
  conversationId: 'c1',
  authorId: 'ana',
  text: `mensagem ${id}`,
  createdAt: '2026-08-10T10:00:00Z',
  ...extra,
});

function makeEngine() {
  return createChat({ currentUserId: 'me', conversations: [group, dm] });
}

const push = (engine: ReturnType<typeof makeEngine>, message: ChatMessage) =>
  engine.execute({ type: 'applyRemote', event: { type: 'message', message } });

describe('NotificationFeed (core headless)', () => {
  it('mensagem remota vira aviso com título e autor já resolvidos', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1'));

    expect(feed.state.count).toBe(1);
    expect(feed.state.items[0]).toMatchObject({
      id: 'm1',
      conversationId: 'c1',
      conversationTitle: 'Financeiro',
      authorName: 'Ana Prado',
      kind: 'message',
      hasAttachments: false,
    });
  });

  it('DM sem título usa o nome do outro participante', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1', { conversationId: 'd1' }));
    expect(feed.state.items[0].conversationTitle).toBe('Ana Prado');
  });

  it('menção ao usuário é destacada e contada à parte', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1'));
    push(engine, remote('m2', { mentions: ['me'] }));

    expect(feed.state.count).toBe(2);
    expect(feed.state.mentionCount).toBe(1);
    expect(feed.state.items[0].kind).toBe('mention'); // mais recente primeiro
  });

  it('only:mentions ignora mensagens comuns', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine, { only: 'mentions' });
    push(engine, remote('m1'));
    expect(feed.state.count).toBe(0);
    push(engine, remote('m2', { mentions: ['me'] }));
    expect(feed.state.count).toBe(1);
  });

  it('não avisa o próprio eco, apagadas, repetidas nem conversa visível', () => {
    const engine = makeEngine();
    const visible = new Set(['d1']);
    const feed = createNotificationFeed(engine, { isVisible: (id) => visible.has(id) });

    push(engine, remote('meu', { authorId: 'me' })); // eco do próprio usuário
    push(engine, remote('apagada', { deletedAt: '2026-08-10T11:00:00Z' }));
    push(engine, remote('na-tela', { conversationId: 'd1' })); // painel aberto
    expect(feed.state.count).toBe(0);

    push(engine, remote('m1'));
    push(engine, remote('m1')); // replay do transporte
    expect(feed.state.count).toBe(1);
  });

  it('ler a conversa limpa os avisos dela (e só dela)', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1'));
    push(engine, remote('m2', { conversationId: 'd1' }));
    expect(feed.state.count).toBe(2);

    engine.execute({ type: 'markRead', conversationId: 'c1' });
    expect(feed.state.items.map((n) => n.conversationId)).toEqual(['d1']);
  });

  it('dismiss, dismissAll e maxItems controlam a fila', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine, { maxItems: 2 });
    push(engine, remote('m1'));
    push(engine, remote('m2'));
    push(engine, remote('m3'));
    expect(feed.state.items.map((n) => n.id)).toEqual(['m3', 'm2']); // mais nova primeiro

    feed.dismiss('m3');
    expect(feed.state.items.map((n) => n.id)).toEqual(['m2']);
    feed.dismissAll();
    expect(feed.state.count).toBe(0);
  });

  it('notifica os inscritos e para após destroy', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    const listener = vi.fn();
    feed.subscribe(listener);

    push(engine, remote('m1'));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(Object.isFrozen(feed.state.items)).toBe(true);

    feed.destroy();
    push(engine, remote('m2'));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(feed.state.count).toBe(1);
  });

  it('apagada antes de ser lida SAI da fila (aviso é ação, não histórico)', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1'));
    push(engine, remote('m2'));
    expect(feed.state.count).toBe(2);

    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message-updated',
        message: { ...remote('m1'), text: '', deletedAt: '2026-08-10T11:00:00Z' },
      },
    });

    expect(feed.state.count).toBe(1);
    expect(feed.state.items.map((n) => n.id)).toEqual(['m2']);
  });

  it('editada antes de ser lida atualiza o TEXTO do aviso', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1'));

    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message-updated',
        message: { ...remote('m1'), text: 'texto corrigido', editedAt: '2026-08-10T11:00:00Z' },
      },
    });

    expect(feed.state.count).toBe(1);
    expect(feed.state.items[0].text).toBe('texto corrigido');
  });

  it('message-updated NÃO cria aviso para mensagem que não estava na fila', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine, { isVisible: () => true }); // nada entra
    push(engine, remote('m1'));
    expect(feed.state.count).toBe(0);

    engine.execute({
      type: 'applyRemote',
      event: { type: 'message-updated', message: { ...remote('m1'), text: 'editada' } },
    });
    expect(feed.state.count).toBe(0);
  });

  it('core NÃO escolhe idioma: sem título/autor conhecidos o texto vem vazio', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [{ id: 'c1', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] }],
    });
    const feed = createNotificationFeed(engine);
    push(engine, remote('m1')); // autor 'ana' não é participante; canal sem título

    expect(feed.state.items[0].conversationTitle).toBe('');
    expect(feed.state.items[0].authorName).toBe('');
  });

  it('o host injeta as reservas traduzidas', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [{ id: 'c1', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] }],
    });
    const feed = createNotificationFeed(engine, {
      fallbacks: { conversationTitle: 'Conversation', authorName: 'Someone' },
    });
    push(engine, remote('m1'));

    expect(feed.state.items[0]).toMatchObject({
      conversationTitle: 'Conversation',
      authorName: 'Someone',
    });
  });

  it('mensagem só com anexo é sinalizada (sem texto)', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    push(engine, {
      ...remote('m1'),
      text: undefined,
      attachments: [{ id: 'a1', name: 'planta.png', mimeType: 'image/png', kind: 'image' }],
    });
    expect(feed.state.items[0]).toMatchObject({ text: '', hasAttachments: true });
  });
  // -- silenciar ----------------------------------------------------------------

  /* Silenciar é sobre INTERRUPÇÃO, não sobre esconder: o aviso some, mas a
     não-lida continua contando na lista de conversas. */
  it('conversa silenciada não gera aviso, mas a não-lida continua', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    engine.execute({ type: 'muteConversation', conversationId: 'c1', muted: true });

    push(engine, remote('m1'));

    expect(feed.state.count).toBe(0);
    expect(engine.query.conversation('c1')?.unreadCount).toBe(1);
  });

  /* Falaram COM você, não perto de você — a exceção clássica do silêncio. */
  it('menção FURA o silêncio', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    engine.execute({ type: 'muteConversation', conversationId: 'c1', muted: true });

    push(engine, remote('m1', { mentions: ['me'] }));

    expect(feed.state.count).toBe(1);
    expect(feed.state.items[0].kind).toBe('mention');
  });

  it('dessilenciar volta a avisar', () => {
    const engine = makeEngine();
    const feed = createNotificationFeed(engine);
    engine.execute({ type: 'muteConversation', conversationId: 'c1', muted: true });
    push(engine, remote('m1'));
    engine.execute({ type: 'muteConversation', conversationId: 'c1', muted: false });
    push(engine, remote('m2'));

    expect(feed.state.count).toBe(1);
    expect(feed.state.items[0].id).toBe('m2');
  });
});
