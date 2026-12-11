import { describe, expect, it, vi } from 'vitest';

import { ChatMessage } from '@mosaicoo/chat/core';

import { ChatApiError, RestChatAdapter } from './rest-adapter';

const msg: ChatMessage = {
  id: 'm1',
  conversationId: 'c1',
  authorId: 'me',
  text: 'oi',
  createdAt: '2026-08-10T10:00:00Z',
};

function makeFetch(payload: unknown, status = 200) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => payload,
    } as Response;
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const make = (fetchImpl: typeof fetch, searchEnabled = false) =>
  new RestChatAdapter({
    baseUrl: 'https://api.local/api/chat',
    headers: () => ({ Authorization: 'Bearer t' }),
    fetchImpl,
    searchEnabled,
  });

describe('RestChatAdapter (docs/backend-contract.md)', () => {
  it('loadMessages monta o cursor e o append faz POST na conversa', async () => {
    const { fetchImpl, calls } = makeFetch({ messages: [], hasMore: false });
    const adapter = make(fetchImpl);

    await adapter.loadMessages('c1', { before: 'x', limit: 30 });
    expect(calls[0].url).toBe(
      'https://api.local/api/chat/conversations/c1/messages?before=x&limit=30',
    );
    expect(calls[0].init?.headers).toMatchObject({ Authorization: 'Bearer t' });

    await adapter.append(msg);
    expect(calls[1].url).toBe('https://api.local/api/chat/conversations/c1/messages');
    expect(calls[1].init?.method).toBe('POST');
    expect(JSON.parse(String(calls[1].init?.body)).id).toBe('m1');
  });

  it('patch e saveConversation usam PATCH/PUT nos recursos certos', async () => {
    const { fetchImpl, calls } = makeFetch({});
    const adapter = make(fetchImpl);
    await adapter.patch(msg);
    expect(calls[0].url).toBe('https://api.local/api/chat/messages/m1');
    expect(calls[0].init?.method).toBe('PATCH');

    await adapter.saveConversation({ id: 'c1', kind: 'channel', participants: [] });
    expect(calls[1].url).toBe('https://api.local/api/chat/conversations/c1');
    expect(calls[1].init?.method).toBe('PUT');
  });

  it('search é capability: ausente por default, presente quando habilitada', async () => {
    const { fetchImpl, calls } = makeFetch([]);
    expect(make(fetchImpl).search).toBeUndefined();

    const searchable = make(fetchImpl, true);
    await searchable.search!('relatório', { conversationId: 'c1' });
    expect(calls[0].url).toBe(
      'https://api.local/api/chat/messages/search?q=relat%C3%B3rio&conversationId=c1',
    );
  });

  it('upload é capability: ausente por default; multipart SEM Content-Type manual', async () => {
    const { fetchImpl, calls } = makeFetch({ id: 'att-9', name: 'foto.png', mimeType: 'image/png' });
    expect(make(fetchImpl).uploadAttachment).toBeUndefined();

    const uploading = new RestChatAdapter({
      baseUrl: 'https://api.local/api/chat',
      headers: () => ({ Authorization: 'Bearer t' }),
      fetchImpl,
      uploadEnabled: true,
    });
    const att = await uploading.uploadAttachment!(new File(['x'], 'foto.png', { type: 'image/png' }));
    expect(att.id).toBe('att-9');
    expect(calls[0].url).toBe('https://api.local/api/chat/attachments');
    expect(calls[0].init?.method).toBe('POST');
    expect(calls[0].init?.body).toBeInstanceOf(FormData);
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined(); // boundary é do browser
    expect(headers['Authorization']).toBe('Bearer t');
  });

  it('HTTP não-2xx vira erro (dispara o rollback otimista do binder)', async () => {
    const { fetchImpl } = makeFetch({ error: 'boom' }, 500);
    await expect(make(fetchImpl).append(msg)).rejects.toThrow('HTTP 500');
  });
  /*
   * O servidor do host responde 400 com { error } e uma frase escrita
   * para o usuário ("Anexo excede o limite de 25 MB."). Jogar isso fora e
   * mostrar "HTTP 400" na tela desperdiça a única informação útil.
   */
  it('erro de API carrega o motivo escrito pelo servidor', async () => {
    const adapter = new RestChatAdapter({
      baseUrl: '/api/chat',
      uploadEnabled: true,
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: 'Anexo excede o limite de 25 MB.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
    });

    const erro = await adapter
      .uploadAttachment!(new File(['x'], 'a.png'))
      .then(() => null)
      .catch((e: unknown) => e as ChatApiError);

    expect(erro).toBeInstanceOf(ChatApiError);
    expect(erro!.status).toBe(400);
    expect(erro!.reason).toBe('Anexo excede o limite de 25 MB.');
  });

  it('sem corpo JSON, o erro fica sem motivo — e não inventa um', async () => {
    const adapter = new RestChatAdapter({
      baseUrl: '/api/chat',
      uploadEnabled: true,
      fetchImpl: async () => new Response('falha do proxy', { status: 502 }),
    });

    const erro = await adapter
      .uploadAttachment!(new File(['x'], 'a.png'))
      .then(() => null)
      .catch((e: unknown) => e as ChatApiError);

    expect(erro!.status).toBe(502);
    expect(erro!.reason).toBeUndefined();
  });
});
