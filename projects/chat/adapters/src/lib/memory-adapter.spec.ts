import { describe, expect, it } from 'vitest';

import { ChatMessage } from '@mosaicoo/chat/core';

import { MemoryChatAdapter } from './memory-adapter';

const msg = (id: string, text: string): ChatMessage => ({
  id,
  conversationId: 'c1',
  authorId: 'u1',
  text,
  createdAt: `2026-08-09T10:00:0${id.length}Z`,
});

describe('MemoryChatAdapter', () => {
  it('carrega o seed e pagina do fim para o começo', async () => {
    const adapter = new MemoryChatAdapter({
      conversations: [{ id: 'c1', kind: 'dm', participants: [] }],
      messages: [msg('a', 'um'), msg('b', 'dois'), msg('c', 'três')],
    });
    const { conversations } = await adapter.load();
    expect(conversations).toHaveLength(1);

    const page = await adapter.loadMessages('c1', { limit: 2 });
    expect(page.messages.map((m) => m.id)).toEqual(['b', 'c']);
    expect(page.hasMore).toBe(true);

    const older = await adapter.loadMessages('c1', { before: 'b', limit: 2 });
    expect(older.messages.map((m) => m.id)).toEqual(['a']);
    expect(older.hasMore).toBe(false);
  });

  it('append acrescenta e patch substitui pela mesma id', async () => {
    const adapter = new MemoryChatAdapter();
    await adapter.append(msg('a', 'original'));
    await adapter.patch({ ...msg('a', 'editada'), editedAt: '2026-08-09T11:00:00Z' });
    const { messages } = await adapter.loadMessages('c1');
    expect(messages).toHaveLength(1);
    expect(messages[0].text).toBe('editada');
    expect(messages[0].editedAt).toBeDefined();
  });

  it('patch de mensagem inexistente falha explicitamente', async () => {
    const adapter = new MemoryChatAdapter();
    await expect(adapter.patch(msg('ghost', 'x'))).rejects.toThrow('ghost');
  });

  it('search filtra por texto, global ou por conversa', async () => {
    const adapter = new MemoryChatAdapter({
      messages: [msg('a', 'Relatório do financeiro'), msg('b', 'almoço?')],
    });
    expect(await adapter.search('financeiro')).toHaveLength(1);
    expect(await adapter.search('FINANCEIRO', { conversationId: 'c1' })).toHaveLength(1);
    expect(await adapter.search('financeiro', { conversationId: 'c2' })).toHaveLength(0);
  });

  it('uploadAttachment deriva o kind do mimeType e mantém metadados', async () => {
    const adapter = new MemoryChatAdapter();
    const image = await adapter.uploadAttachment(
      new File(['x'], 'foto.png', { type: 'image/png' }),
    );
    expect(image).toMatchObject({ id: 'att-1', name: 'foto.png', kind: 'image' });

    const audio = await adapter.uploadAttachment(
      new File(['x'], 'voz.webm', { type: 'audio/webm' }),
    );
    expect(audio.kind).toBe('audio');
    expect(audio.id).toBe('att-2');

    const doc = await adapter.uploadAttachment(new File(['x'], 'sem-tipo.bin', { type: '' }));
    expect(doc.kind).toBe('file');
    expect(doc.mimeType).toBe('application/octet-stream');
  });

  it('higiene de instância: duas instâncias não compartilham nada', async () => {
    const a = new MemoryChatAdapter();
    const b = new MemoryChatAdapter();
    await a.append(msg('a', 'só na instância A'));
    expect((await b.loadMessages('c1')).messages).toHaveLength(0);
  });
});
