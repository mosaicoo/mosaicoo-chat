import { ChatEngine } from '@mosaicoo/chat/core';

export interface OllamaAssistantOptions {
  /** Ex.: 'http://localhost:11434' (exige OLLAMA_ORIGINS liberado para a origem do playground). */
  baseUrl: string;
  /** Ex.: 'qwen2.5:3b'. */
  model: string;
  /** Prompt de sistema (persona do assistente). */
  system?: string;
  /** fetch injetável (testes). */
  fetchImpl?: typeof fetch;
}

/** Instância local — o padrão quando a página não diz outro endereço. */
export const OLLAMA_DEFAULT_URL = 'http://localhost:11434';

/**
 * Endereço do Ollama a partir da query string: `?ollama=http://host:11434`.
 * Sem o parâmetro (ou com valor que não é http/https), vale o padrão local.
 * O endereço NÃO fica em código: cada ambiente informa o seu na URL.
 */
export function resolveOllamaBaseUrl(search: string): string {
  const valor = new URLSearchParams(search).get('ollama')?.trim();
  if (!valor) return OLLAMA_DEFAULT_URL;
  try {
    const url = new URL(valor);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return OLLAMA_DEFAULT_URL;
    return url.origin;
  } catch {
    return OLLAMA_DEFAULT_URL;
  }
}

interface OllamaChunk {
  message?: { content?: string };
  done?: boolean;
}

/**
 * Assistente REAL via Ollama (LLM na rede local do host) — a versão "de
 * verdade" do DemoAssistant: mesma coreografia de eventos do contrato
 * (typing → shell → fatias acumulando), mas as fatias vêm do stream NDJSON
 * do `/api/chat` do Ollama.
 *
 * Continua sendo código de HOST (playground/referência): a lib não conhece
 * LLM nenhuma — em produção este papel é do gateway do back-end
 * (docs/integration-guide.md). Opt-in na demo via `?ai=ollama`.
 */
export class OllamaAssistant {
  private readonly off: () => void;
  private controller: AbortController | null = null;
  private counter = 0;

  constructor(
    private readonly engine: ChatEngine,
    private readonly conversationId: string,
    private readonly assistantId: string,
    private readonly localUserId: string,
    private readonly options: OllamaAssistantOptions,
  ) {
    this.off = engine.on('after:send', (message) => {
      if (message.conversationId !== conversationId) return;
      if (message.authorId !== localUserId) return;
      void this.respond();
    });
  }

  destroy(): void {
    this.off();
    this.controller?.abort();
    this.controller = null;
  }

  /** O Ollama está acessível? (timeout curto — decide real × demo). */
  static async probe(
    baseUrl: string,
    fetchImpl: typeof fetch = fetch,
    timeoutMs = 1500,
  ): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}/api/tags`, { signal: controller.signal });
      return response.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Completação SEM streaming (base da capability de resumo). */
  static async complete(
    options: OllamaAssistantOptions,
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  ): Promise<string> {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${options.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: options.model, stream: false, messages }),
    });
    if (!response.ok) throw new Error(`ollama: HTTP ${response.status}`);
    const data = (await response.json()) as OllamaChunk;
    return data.message?.content?.trim() ?? '';
  }

  // ---------------------------------------------------------------------

  /** Histórico da conversa no formato do Ollama (janela das últimas 12). */
  private history(): { role: 'system' | 'user' | 'assistant'; content: string }[] {
    const turns = this.engine.query
      .messagesOf(this.conversationId)
      .filter((m) => m.text && !m.deletedAt)
      .slice(-12)
      .map((m) => ({
        role: (m.authorId === this.assistantId ? 'assistant' : 'user') as
          | 'assistant'
          | 'user',
        content: m.text!,
      }));
    return this.options.system
      ? [{ role: 'system' as const, content: this.options.system }, ...turns]
      : turns;
  }

  private apply(id: string, text: string): void {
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
  }

  private async respond(): Promise<void> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const id = `ollama-${++this.counter}-${Date.now().toString(36)}`;
    const messages = this.history(); // ANTES do shell (texto vazio ficaria de fora de qualquer forma)

    this.engine.execute({
      type: 'applyRemote',
      event: {
        type: 'typing',
        conversationId: this.conversationId,
        participantId: this.assistantId,
      },
    });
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
    });

    this.controller?.abort();
    this.controller = new AbortController();
    let text = '';
    let lastApply = 0;
    try {
      const response = await fetchImpl(`${this.options.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.options.model, stream: true, messages }),
        signal: this.controller.signal,
      });
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

      // stream NDJSON: uma linha JSON por fatia; aplica no máx. a cada 80ms
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const chunk = JSON.parse(line) as OllamaChunk;
          const piece = chunk.message?.content ?? '';
          if (piece) text += piece;
          const now = Date.now();
          if (piece && (chunk.done || now - lastApply > 80)) {
            lastApply = now;
            this.apply(id, text);
          }
        }
      }
      this.apply(id, text || '…');
    } catch (error) {
      this.apply(
        id,
        text ||
          `(assistente indisponível — não consegui falar com o Ollama em ${this.options.baseUrl}: ${String(error)})`,
      );
    }
  }
}
