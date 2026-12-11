import { describe, expect, it, vi } from 'vitest';

import { ChatMessage, Conversation } from '../model/types';
import { createChat } from './engine';

const conv = (id: string, extra?: Partial<Conversation>): Conversation => ({
  id,
  kind: 'channel',
  title: id,
  participants: [
    { id: 'me', name: 'Eu', role: 'member' },
    { id: 'ana', name: 'Ana', role: 'admin' },
  ],
  ...extra,
});

const msg = (id: string, extra?: Partial<ChatMessage>): ChatMessage => ({
  id,
  conversationId: 'c1',
  authorId: 'me',
  text: `texto ${id}`,
  createdAt: `2026-08-09T10:00:00.00${id.length}Z`,
  ...extra,
});

/** Sessão padrão dos testes: relógio e ids determinísticos. */
function makeEngine(extra?: Parameters<typeof createChat>[0]['conversations']) {
  let tick = 0;
  return createChat({
    currentUserId: 'me',
    conversations: extra ?? [conv('c1')],
    now: () => `2026-08-09T12:00:0${tick++}.000Z`,
    newId: () => `gen-${tick}`,
  });
}

describe('ChatEngine — send', () => {
  it('fluxo otimista: nasce sending, vira lastMessage e promove a conversa', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [
        conv('c1', { lastMessage: msg('old', { createdAt: '2026-08-01T00:00:00Z' }) }),
        conv('c2', { lastMessage: msg('new', { conversationId: 'c2', createdAt: '2026-08-05T00:00:00Z' }) }),
      ],
    });
    expect(engine.state.conversations[0].id).toBe('c2');

    const result = engine.execute({ type: 'send', conversationId: 'c1', text: '  olá  ' });
    expect(result.ok).toBe(true);
    const sent = engine.query.messagesOf('c1').at(-1)!;
    expect(sent.id).toBe(result.messageId);
    expect(sent.status).toBe('sending');
    expect(sent.text).toBe('olá'); // trim
    expect(engine.state.conversations[0].id).toBe('c1'); // promovida
    expect(engine.state.conversations[0].lastMessage?.id).toBe(sent.id);
  });

  it('send transporta anexos, menções e a marca de encaminhada (F6)', () => {
    const engine = makeEngine();
    const result = engine.execute({
      type: 'send',
      conversationId: 'c1',
      text: 'segue o relatório, @Ana',
      attachments: [{ id: 'att-1', name: 'relatorio.pdf', mimeType: 'application/pdf' }],
      mentions: ['ana'],
      forwarded: true,
    });
    expect(result.ok).toBe(true);
    const sent = engine.query.messagesOf('c1')[0];
    expect(sent.attachments?.[0].name).toBe('relatorio.pdf');
    expect(sent.mentions).toEqual(['ana']);
    expect(sent.forwarded).toBe(true);
  });

  it('emite before:send (cancelável) e after:send na ordem', () => {
    const engine = makeEngine();
    const order: string[] = [];
    engine.on('before:send', () => order.push('before'));
    engine.on('after:send', (m) => order.push(`after:${m.text}`));
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi' });
    expect(order).toEqual(['before', 'after:oi']);
  });

  it('before:send cancelado aborta com o motivo', () => {
    const engine = makeEngine();
    engine.on('before:send', (e) => e.cancel('política do host'));
    const result = engine.execute({ type: 'send', conversationId: 'c1', text: 'oi' });
    expect(result).toEqual({ ok: false, error: 'política do host' });
    expect(engine.query.messagesOf('c1')).toHaveLength(0);
  });

  it('valida conversa, texto vazio, readOnly e broadcast', () => {
    const engine = makeEngine();
    expect(engine.execute({ type: 'send', conversationId: 'x', text: 'a' }).error).toBe(
      'conversation-not-found',
    );
    expect(engine.execute({ type: 'send', conversationId: 'c1', text: '   ' }).error).toBe(
      'empty-message',
    );

    const ro = createChat({ currentUserId: 'me', conversations: [conv('c1')], readOnly: true });
    expect(ro.execute({ type: 'send', conversationId: 'c1', text: 'a' }).error).toBe('read-only');

    const cast = createChat({
      currentUserId: 'me',
      conversations: [conv('avisos', { broadcast: true })],
    });
    expect(cast.execute({ type: 'send', conversationId: 'avisos', text: 'a' }).error).toBe(
      'not-allowed',
    );

    const admin = createChat({
      currentUserId: 'ana',
      conversations: [conv('avisos', { broadcast: true })],
    });
    expect(admin.execute({ type: 'send', conversationId: 'avisos', text: 'a' }).ok).toBe(true);
  });
});

describe('ChatEngine — edit / delete / react', () => {
  it('edit marca editedAt e emite previous/next', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'original', id: 'm1' });
    const seen = vi.fn();
    engine.on('after:edit', seen);

    const result = engine.execute({
      type: 'edit',
      conversationId: 'c1',
      messageId: 'm1',
      text: 'corrigida',
    });
    expect(result.ok).toBe(true);
    const edited = engine.query.messagesOf('c1')[0];
    expect(edited.text).toBe('corrigida');
    expect(edited.editedAt).toBeDefined();
    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({
        previous: expect.objectContaining({ text: 'original' }),
        next: expect.objectContaining({ text: 'corrigida' }),
      }),
    );
  });

  it('só o autor edita/apaga; mensagem apagada não muda mais', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1')],
      messages: [msg('deles', { authorId: 'ana' })],
    });
    expect(
      engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'deles', text: 'x' }).error,
    ).toBe('not-author');
    expect(
      engine.execute({ type: 'delete', conversationId: 'c1', messageId: 'deles' }).error,
    ).toBe('not-author');

    engine.execute({ type: 'send', conversationId: 'c1', text: 'minha', id: 'm1' });
    engine.execute({ type: 'delete', conversationId: 'c1', messageId: 'm1' });
    const tombstone = engine.query.messagesOf('c1').find((m) => m.id === 'm1')!;
    expect(tombstone.deletedAt).toBeDefined();
    expect(tombstone.text).toBe('minha'); // auditoria: o registro permanece
    expect(
      engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'x' }).error,
    ).toBe('deleted');
  });

  it('react alterna a reação do usuário e remove entradas vazias', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1')],
      messages: [msg('m1', { authorId: 'ana', reactions: [{ emoji: '👍', participantIds: ['ana'] }] })],
    });
    const cmd = { type: 'react', conversationId: 'c1', messageId: 'm1', emoji: '👍' } as const;

    engine.execute(cmd); // adere
    expect(engine.query.messagesOf('c1')[0].reactions).toEqual([
      { emoji: '👍', participantIds: ['ana', 'me'] },
    ]);
    engine.execute(cmd); // sai
    expect(engine.query.messagesOf('c1')[0].reactions).toEqual([
      { emoji: '👍', participantIds: ['ana'] },
    ]);

    engine.execute({ ...cmd, emoji: '🎉' });
    engine.execute({ ...cmd, emoji: '🎉' }); // entrada 🎉 esvaziou → some
    expect(engine.query.messagesOf('c1')[0].reactions).toEqual([
      { emoji: '👍', participantIds: ['ana'] },
    ]);
  });
});

describe('ChatEngine — não-lidas e remoto', () => {
  it('mensagem remota de outro autor incrementa unread; markRead zera', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r1', { authorId: 'ana' }) },
    });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r2', { authorId: 'ana' }) },
    });
    expect(engine.query.conversation('c1')?.unreadCount).toBe(2);
    expect(engine.query.unreadTotal()).toBe(2);

    const read = vi.fn();
    engine.on('after:read', read);
    engine.execute({ type: 'markRead', conversationId: 'c1' });
    expect(engine.query.conversation('c1')?.unreadCount).toBe(0);
    expect(read).toHaveBeenCalledWith({ conversationId: 'c1' });
  });

  it('remoto é idempotente por id (replay não duplica nem soma unread)', () => {
    const engine = makeEngine();
    const event = { type: 'message', message: msg('r1', { authorId: 'ana' }) } as const;
    engine.execute({ type: 'applyRemote', event });
    engine.execute({ type: 'applyRemote', event });
    expect(engine.query.messagesOf('c1')).toHaveLength(1);
    expect(engine.query.conversation('c1')?.unreadCount).toBe(1);
  });

  it('mensagem remota do PRÓPRIO usuário não conta como não-lida', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('meu-eco', { authorId: 'me' }) },
    });
    expect(engine.query.conversation('c1')?.unreadCount ?? 0).toBe(0);
  });

  it('apagada antes de ser lida DECREMENTA a não-lida (lápide não é novidade)', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r1', { authorId: 'ana' }) },
    });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r2', { authorId: 'ana' }) },
    });
    expect(engine.query.conversation('c1')?.unreadCount).toBe(2);

    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message-updated',
        message: msg('r1', { authorId: 'ana', text: '', deletedAt: '2026-08-10T12:00:00Z' }),
      },
    });

    expect(engine.query.conversation('c1')?.unreadCount).toBe(1);
    // a LÁPIDE continua na conversa: o rastro pertence ao histórico
    expect(engine.query.messagesOf('c1').find((m) => m.id === 'r1')?.deletedAt).toBeTruthy();
  });

  it('apagar de novo (replay) não decrementa duas vezes, nem abaixo de zero', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r1', { authorId: 'ana' }) },
    });
    const tombstone = {
      type: 'message-updated',
      message: msg('r1', { authorId: 'ana', text: '', deletedAt: '2026-08-10T12:00:00Z' }),
    } as const;
    engine.execute({ type: 'applyRemote', event: tombstone });
    engine.execute({ type: 'applyRemote', event: tombstone });
    expect(engine.query.conversation('c1')?.unreadCount).toBe(0);
  });

  it('apagar mensagem JÁ LIDA não mexe no contador', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message', message: msg('r1', { authorId: 'ana' }) },
    });
    engine.execute({ type: 'markRead', conversationId: 'c1' });
    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message-updated',
        message: msg('r1', { authorId: 'ana', text: '', deletedAt: '2026-08-10T12:00:00Z' }),
      },
    });
    expect(engine.query.conversation('c1')?.unreadCount ?? 0).toBe(0);
  });

  it('recibo read marca ✓✓ nas minhas mensagens até o messageId', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1')],
      messages: [
        msg('a', { status: 'sent' }),
        msg('b', { status: 'delivered' }),
        msg('c', { status: 'sent' }),
        msg('deles', { authorId: 'ana' }),
      ],
    });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'read', conversationId: 'c1', participantId: 'ana', messageId: 'b' },
    });
    const byId = Object.fromEntries(engine.query.messagesOf('c1').map((m) => [m.id, m.status]));
    expect(byId['a']).toBe('read');
    expect(byId['b']).toBe('read');
    expect(byId['c']).toBe('sent'); // depois do cursor: intacta
    expect(byId['deles']).toBeUndefined(); // mensagem deles não é recibo meu
  });

  it('message-updated substitui a versão local (canônica do servidor)', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'message-updated', message: msg('m1', { text: 'oi', status: 'sent' }) },
    });
    expect(engine.query.messagesOf('c1')[0].status).toBe('sent');
  });
});

describe('ChatEngine — falha de persistência e histórico', () => {
  it('markFailed marca failed e emite persist:error com motivo', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    const seen = vi.fn();
    engine.on('persist:error', seen);
    engine.execute({ type: 'markFailed', conversationId: 'c1', messageId: 'm1', reason: 'HTTP 500' });
    expect(engine.query.messagesOf('c1')[0].status).toBe('failed');
    expect(seen).toHaveBeenCalledWith({
      message: expect.objectContaining({ id: 'm1', status: 'failed' }),
      reason: 'HTTP 500',
    });
  });

  it('revert restaura a versão anterior (rollback otimista)', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'original', id: 'm1' });
    const previous = engine.query.messagesOf('c1')[0];
    engine.execute({ type: 'edit', conversationId: 'c1', messageId: 'm1', text: 'editada' });
    engine.execute({ type: 'revert', conversationId: 'c1', message: previous, reason: 'rejeitado' });
    expect(engine.query.messagesOf('c1')[0].text).toBe('original');
  });

  it('resend: só mensagem failed do autor volta a sending e re-emite after:send', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi', id: 'm1' });
    expect(
      engine.execute({ type: 'resend', conversationId: 'c1', messageId: 'm1' }).error,
    ).toBe('not-failed');

    engine.execute({ type: 'markFailed', conversationId: 'c1', messageId: 'm1' });
    const resent = vi.fn();
    engine.on('after:send', resent);
    const result = engine.execute({ type: 'resend', conversationId: 'c1', messageId: 'm1' });
    expect(result.ok).toBe(true);
    expect(engine.query.messagesOf('c1')[0].status).toBe('sending');
    expect(resent).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1', status: 'sending' }));
  });

  it('presence remota propaga ao participante em todas as conversas', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1'), conv('c2')],
    });
    engine.execute({
      type: 'applyRemote',
      event: { type: 'presence', participantId: 'ana', presence: 'online' },
    });
    for (const id of ['c1', 'c2']) {
      expect(
        engine.query.conversation(id)?.participants.find((p) => p.id === 'ana')?.presence,
      ).toBe('online');
    }
  });

  it('ingest older antepõe a página e deduplica por id', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1')],
      messages: [msg('c')],
    });
    engine.execute({
      type: 'ingest',
      conversationId: 'c1',
      messages: [msg('a'), msg('b'), msg('c')],
      position: 'older',
    });
    expect(engine.query.messagesOf('c1').map((m) => m.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('ChatEngine — governança (F3)', () => {
  it('createConversation: criador sem papel vira owner; id duplicado falha', () => {
    const engine = makeEngine();
    const result = engine.execute({
      type: 'createConversation',
      conversation: {
        id: 'setor-fin',
        kind: 'channel',
        title: 'Financeiro',
        participants: [{ id: 'me', name: 'Eu' }, { id: 'ana', name: 'Ana', role: 'member' }],
      },
    });
    expect(result.ok).toBe(true);
    const created = engine.query.conversation('setor-fin')!;
    expect(created.participants.find((p) => p.id === 'me')?.role).toBe('owner');
    expect(created.createdAt).toBeDefined();

    expect(
      engine.execute({
        type: 'createConversation',
        conversation: { id: 'setor-fin', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] },
      }).error,
    ).toBe('duplicate-id');
    expect(
      engine.execute({
        type: 'createConversation',
        conversation: { id: 'x', kind: 'channel', participants: [{ id: 'ana', name: 'Ana' }] },
      }).error,
    ).toBe('creator-not-participant');
  });

  it('arquivada recusa send/edit/react; desarquivar reabre', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1', { participants: [{ id: 'me', name: 'Eu', role: 'owner' }] })],
      messages: [msg('m1')],
    });
    expect(
      engine.execute({ type: 'archiveConversation', conversationId: 'c1', archived: true }).ok,
    ).toBe(true);
    expect(engine.execute({ type: 'send', conversationId: 'c1', text: 'oi' }).error).toBe('archived');
    expect(
      engine.execute({ type: 'react', conversationId: 'c1', messageId: 'm1', emoji: '👍' }).error,
    ).toBe('archived');

    engine.execute({ type: 'archiveConversation', conversationId: 'c1', archived: false });
    expect(engine.execute({ type: 'send', conversationId: 'c1', text: 'oi' }).ok).toBe(true);
  });

  it('gestão exige papel: member não arquiva/renomeia; admin sim; dm nunca', () => {
    const engine = makeEngine(); // me = member, ana = admin
    expect(
      engine.execute({ type: 'archiveConversation', conversationId: 'c1', archived: true }).error,
    ).toBe('not-allowed');
    expect(
      engine.execute({ type: 'renameConversation', conversationId: 'c1', title: 'X' }).error,
    ).toBe('not-allowed');

    const admin = createChat({ currentUserId: 'ana', conversations: [conv('c1')] });
    expect(
      admin.execute({ type: 'renameConversation', conversationId: 'c1', title: '  Novo  ' }).ok,
    ).toBe(true);
    expect(admin.query.conversation('c1')?.title).toBe('Novo');

    const dm = createChat({
      currentUserId: 'me',
      conversations: [
        { id: 'd1', kind: 'dm', participants: [{ id: 'me', name: 'Eu' }, { id: 'ana', name: 'Ana' }] },
      ],
    });
    expect(
      dm.execute({ type: 'renameConversation', conversationId: 'd1', title: 'X' }).error,
    ).toBe('not-supported');
  });

  it('participantes: duplicado falha, owner protegido, self-leave livre (menos owner)', () => {
    const admin = createChat({
      currentUserId: 'ana',
      conversations: [
        conv('c1', {
          participants: [
            { id: 'own', name: 'Dono', role: 'owner' },
            { id: 'ana', name: 'Ana', role: 'admin' },
            { id: 'me', name: 'Eu', role: 'member' },
          ],
        }),
      ],
    });
    expect(
      admin.execute({
        type: 'addParticipant',
        conversationId: 'c1',
        participant: { id: 'ana', name: 'Ana' },
      }).error,
    ).toBe('duplicate-participant');
    expect(
      admin.execute({ type: 'removeParticipant', conversationId: 'c1', participantId: 'own' }).error,
    ).toBe('cannot-remove-owner');
    expect(
      admin.execute({
        type: 'addParticipant',
        conversationId: 'c1',
        participant: { id: 'novo', name: 'Novato', role: 'member' },
      }).ok,
    ).toBe(true);

    // member sai de si mesmo sem papel de gestão
    const member = createChat({
      currentUserId: 'me',
      conversations: [admin.query.conversation('c1')!],
    });
    expect(
      member.execute({ type: 'removeParticipant', conversationId: 'c1', participantId: 'me' }).ok,
    ).toBe(true);
    expect(member.query.conversation('c1')?.participants.some((p) => p.id === 'me')).toBe(false);

    const owner = createChat({
      currentUserId: 'own',
      conversations: [conv('c1', { participants: [{ id: 'own', name: 'Dono', role: 'owner' }] })],
    });
    expect(
      owner.execute({ type: 'removeParticipant', conversationId: 'c1', participantId: 'own' }).error,
    ).toBe('owner-cannot-leave');
  });

  it('papéis: só owner muda; conceder owner transfere (o atual vira admin)', () => {
    const base = conv('c1', {
      participants: [
        { id: 'own', name: 'Dono', role: 'owner' },
        { id: 'ana', name: 'Ana', role: 'admin' },
      ],
    });
    const admin = createChat({ currentUserId: 'ana', conversations: [base] });
    expect(
      admin.execute({
        type: 'setParticipantRole',
        conversationId: 'c1',
        participantId: 'own',
        role: 'member',
      }).error,
    ).toBe('owner-only');

    const owner = createChat({ currentUserId: 'own', conversations: [base] });
    expect(
      owner.execute({
        type: 'setParticipantRole',
        conversationId: 'c1',
        participantId: 'own',
        role: 'member',
      }).error,
    ).toBe('cannot-change-own-role');
    expect(
      owner.execute({
        type: 'setParticipantRole',
        conversationId: 'c1',
        participantId: 'ana',
        role: 'owner',
      }).ok,
    ).toBe(true);
    const roles = Object.fromEntries(
      owner.query.conversation('c1')!.participants.map((p) => [p.id, p.role]),
    );
    expect(roles).toEqual({ own: 'admin', ana: 'owner' });
  });

  it('host.can veta além da política do core (forbidden-by-host)', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1')],
      messages: [msg('m1')],
      host: { can: (action) => action !== 'react' && action !== 'create-conversation' },
    });
    expect(engine.execute({ type: 'send', conversationId: 'c1', text: 'ok' }).ok).toBe(true);
    expect(
      engine.execute({ type: 'react', conversationId: 'c1', messageId: 'm1', emoji: '👍' }).error,
    ).toBe('forbidden-by-host');
    expect(
      engine.execute({
        type: 'createConversation',
        conversation: { id: 'x', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] },
      }).error,
    ).toBe('forbidden-by-host');
  });

  it('fixar: preferência pessoal (vale em DM), fixadas primeiro, limite default 3', () => {
    const dm: Conversation = {
      id: 'd1',
      kind: 'dm',
      participants: [{ id: 'me', name: 'Eu' }, { id: 'ana', name: 'Ana' }],
    };
    const engine = createChat({
      currentUserId: 'me',
      conversations: [
        conv('c1', { lastMessage: msg('a', { createdAt: '2026-08-09T10:00:00Z' }) }),
        conv('c2', { lastMessage: msg('b', { conversationId: 'c2', createdAt: '2026-08-10T10:00:00Z' }) }),
        conv('c3'),
        dm,
      ],
    });
    // member fixa (sem papel) e DM também
    expect(engine.execute({ type: 'pinConversation', conversationId: 'c1', pinned: true }).ok).toBe(true);
    expect(engine.execute({ type: 'pinConversation', conversationId: 'd1', pinned: true }).ok).toBe(true);
    // fixadas primeiro, mesmo com c2 mais ativa
    expect(engine.state.conversations.map((c) => c.id).slice(0, 2)).toEqual(['c1', 'd1']);

    engine.execute({ type: 'pinConversation', conversationId: 'c3', pinned: true });
    expect(
      engine.execute({ type: 'pinConversation', conversationId: 'c2', pinned: true }).error,
    ).toBe('pin-limit'); // 4ª fixada estoura o default 3

    engine.execute({ type: 'pinConversation', conversationId: 'c1', pinned: false });
    expect(engine.execute({ type: 'pinConversation', conversationId: 'c2', pinned: true }).ok).toBe(true);
  });

  it('maxPinned é configurável', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1'), conv('c2')],
      maxPinned: 1,
    });
    engine.execute({ type: 'pinConversation', conversationId: 'c1', pinned: true });
    expect(
      engine.execute({ type: 'pinConversation', conversationId: 'c2', pinned: true }).error,
    ).toBe('pin-limit');
  });

  it('after:conversation carrega previous; revert restaura ou remove criação', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1', { participants: [{ id: 'me', name: 'Eu', role: 'owner' }] })],
    });
    const seen: string[] = [];
    engine.on('after:conversation', (e) => seen.push(`${e.change}:${e.previous ? 'prev' : '-'}`));

    engine.execute({ type: 'renameConversation', conversationId: 'c1', title: 'Renomeada' });
    engine.execute({
      type: 'createConversation',
      conversation: { id: 'nova', kind: 'channel', participants: [{ id: 'me', name: 'Eu' }] },
    });
    expect(seen).toEqual(['rename:prev', 'create:-']);

    // rollback de criação: a conversa some
    engine.execute({ type: 'revertConversation', conversationId: 'nova', reason: 'HTTP 500' });
    expect(engine.query.conversation('nova')).toBeUndefined();
  });
});

describe('ChatEngine — estado e higiene', () => {
  it('snapshots são congelados (imutabilidade real)', () => {
    const engine = makeEngine();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'oi' });
    expect(Object.isFrozen(engine.state)).toBe(true);
    expect(Object.isFrozen(engine.state.conversations)).toBe(true);
    expect(Object.isFrozen(engine.query.messagesOf('c1'))).toBe(true);
    expect(Object.isFrozen(engine.query.messagesOf('c1')[0])).toBe(true);
  });

  it('subscribe notifica a cada snapshot; unsubscribe para', () => {
    const engine = makeEngine();
    const listener = vi.fn();
    const off = engine.subscribe(listener);
    engine.execute({ type: 'send', conversationId: 'c1', text: 'a' });
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    off();
    engine.execute({ type: 'send', conversationId: 'c1', text: 'b' });
    expect(listener.mock.calls.length).toBe(calls);
  });

  it('duas sessões nunca compartilham estado', () => {
    const a = makeEngine();
    const b = makeEngine();
    a.execute({ type: 'send', conversationId: 'c1', text: 'só em A' });
    expect(b.query.messagesOf('c1')).toHaveLength(0);
  });

  it('seed sem lastMessage deriva a mais recente (prévia + ordenação)', () => {
    const engine = createChat({
      currentUserId: 'me',
      conversations: [conv('c1'), conv('c2')],
      messages: [
        msg('velha', { createdAt: '2026-08-01T00:00:00Z' }),
        msg('nova', { createdAt: '2026-08-09T00:00:00Z' }),
        msg('c2-unica', { conversationId: 'c2', createdAt: '2026-08-05T00:00:00Z' }),
      ],
    });
    expect(engine.query.conversation('c1')?.lastMessage?.id).toBe('nova');
    expect(engine.state.conversations.map((c) => c.id)).toEqual(['c1', 'c2']);
  });

  it('upsertConversation adiciona ou substitui mantendo a ordenação', () => {
    const engine = makeEngine();
    engine.execute({
      type: 'upsertConversation',
      conversation: conv('c2', {
        lastMessage: msg('x', { conversationId: 'c2', createdAt: '2026-08-09T23:59:00Z' }),
      }),
    });
    expect(engine.state.conversations.map((c) => c.id)).toEqual(['c2', 'c1']);
    engine.execute({ type: 'upsertConversation', conversation: conv('c2', { title: 'renomeada' }) });
    expect(engine.query.conversation('c2')?.title).toBe('renomeada');
    expect(engine.state.conversations).toHaveLength(2);
  });
});
