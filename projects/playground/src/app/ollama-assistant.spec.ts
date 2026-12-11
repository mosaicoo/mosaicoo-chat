import { describe, expect, it, vi } from 'vitest';

import { createChat } from '@mosaicoo/chat/core';

import { OLLAMA_DEFAULT_URL, resolveOllamaBaseUrl, OllamaAssistant } from './ollama-assistant';

const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

function makeEngine() {
  return createChat({
    currentUserId: 'me',
    conversations: [
      {
        id: 'ai',
        kind: 'ai',
        participants: [
          { id: 'me', name: 'Eu' },
          { id: 'bot', name: 'Bot' },
        ],
      },
    ],
  });
}

/** Response com corpo NDJSON em stream (formato do /api/chat do Ollama). */
function ndjsonResponse(lines: object[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

describe('OllamaAssistant (LLM real do playground)', () => {
  it('envia o histórico ao /api/chat e ACUMULA as fatias do stream na bolha', async () => {
    const engine = makeEngine();
    const fetchImpl = vi.fn(async () =>
      ndjsonResponse([
        { message: { content: 'Olá! ' }, done: false },
        { message: { content: 'Posso ajudar ' }, done: false },
        { message: { content: 'com a central.' }, done: true },
      ]),
    ) as unknown as typeof fetch;

    const assistant = new OllamaAssistant(engine, 'ai', 'bot', 'me', {
      baseUrl: 'http://ollama.local:11434',
      model: 'qwen2.5:3b',
      system: 'Você é o assistente.',
      fetchImpl,
    });

    engine.execute({ type: 'send', conversationId: 'ai', text: 'oi!' });
    await flush();

    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('http://ollama.local:11434/api/chat');
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.model).toBe('qwen2.5:3b');
    expect(body.stream).toBe(true);
    expect(body.messages[0]).toEqual({ role: 'system', content: 'Você é o assistente.' });
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'oi!' });

    const reply = engine.query.messagesOf('ai').at(-1)!;
    expect(reply.authorId).toBe('bot');
    expect(reply.text).toBe('Olá! Posso ajudar com a central.');
    assistant.destroy();
  });

  it('Ollama fora do ar: a bolha explica em vez de quebrar', async () => {
    const engine = makeEngine();
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;
    const assistant = new OllamaAssistant(engine, 'ai', 'bot', 'me', {
      baseUrl: 'http://ollama.local:11434',
      model: 'qwen2.5:3b',
      fetchImpl,
    });

    engine.execute({ type: 'send', conversationId: 'ai', text: 'oi!' });
    await flush();
    expect(engine.query.messagesOf('ai').at(-1)!.text).toContain('assistente indisponível');
    assistant.destroy();
  });

  it('probe: true com 200, false com erro de rede', async () => {
    const ok = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    expect(await OllamaAssistant.probe('http://x', ok)).toBe(true);

    const down = vi.fn(async () => {
      throw new Error('sem rota');
    }) as unknown as typeof fetch;
    expect(await OllamaAssistant.probe('http://x', down)).toBe(false);
  });

  it('complete (resumo): usa stream:false e devolve o conteúdo', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ message: { content: ' Resumo pronto. ' } }), {
        status: 200,
      }),
    ) as unknown as typeof fetch;
    const out = await OllamaAssistant.complete(
      { baseUrl: 'http://x', model: 'm', fetchImpl },
      [{ role: 'user', content: 'resuma' }],
    );
    expect(out).toBe('Resumo pronto.');
    const body = JSON.parse(
      String(((fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1] as RequestInit).body),
    );
    expect(body.stream).toBe(false);
  });
});

/* O endereço do Ollama não fica em código: vem da URL da página, com a
   instância local como padrão. */
describe('resolveOllamaBaseUrl', () => {
  it('sem parâmetro, usa a instância local', () => {
    expect(resolveOllamaBaseUrl('')).toBe(OLLAMA_DEFAULT_URL);
    expect(resolveOllamaBaseUrl('?ai=ollama')).toBe('http://localhost:11434');
  });

  it('?ollama= aponta para outra instância (só a origem)', () => {
    expect(resolveOllamaBaseUrl('?ai=ollama&ollama=http://ollama.local:11434/api/')).toBe(
      'http://ollama.local:11434',
    );
    expect(resolveOllamaBaseUrl('?ollama=https://ia.exemplo.test')).toBe('https://ia.exemplo.test');
  });

  it('valor inválido ou protocolo estranho cai no padrão', () => {
    expect(resolveOllamaBaseUrl('?ollama=nao-e-url')).toBe(OLLAMA_DEFAULT_URL);
    expect(resolveOllamaBaseUrl('?ollama=javascript:alert(1)')).toBe(OLLAMA_DEFAULT_URL);
  });
});
