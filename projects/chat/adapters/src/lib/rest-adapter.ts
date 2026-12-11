import { ChatAttachment, ChatMessage, Conversation } from '@mosaicoo/chat/core';

import { ChatDataAdapter, ChatExport, ChatExportFormat } from './data-adapter';

export interface RestChatAdapterOptions {
  /** Base da API de chat do host (ex.: 'https://api.exemplo.com/api/chat'). */
  baseUrl: string;
  /** Headers por requisição (token do usuário/tenant — responsabilidade do host). */
  headers?: () => Record<string, string>;
  /** fetch injetável (testes/ambientes sem global). */
  fetchImpl?: typeof fetch;
  /** Liga a capability de busca (exige o endpoint no servidor — docs/backend-contract.md). */
  searchEnabled?: boolean;
  /** Liga a capability de anexos (exige `POST /attachments` — docs/backend-contract.md). */
  uploadEnabled?: boolean;
  /** Liga a exportação (exige `GET /conversations/{id}/export` — docs/backend-contract.md). */
  exportEnabled?: boolean;
  /** Liga o recibo de leitura (exige `POST /conversations/{id}/read` — §2.1). */
  markReadEnabled?: boolean;
}

/**
 * Erro de chamada ao chat-api. O `reason` carrega a mensagem que o
 * SERVIDOR escreveu para o usuário (corpo `{ error }` do contrato,
 * docs/backend-contract.md) — a UI mostra isso em vez de um código HTTP.
 *
 * Sem essa distinção, "Anexo excede o limite de 25 MB." virava
 * "HTTP 400" na tela, e o usuário ficava sem saber o que fazer.
 */
export class ChatApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'ChatApiError';
  }
}

/** Lê o `{ error }` do corpo; corpo vazio ou não-JSON simplesmente não tem. */
async function motivoDoServidor(response: Response): Promise<string | undefined> {
  try {
    const corpo = (await response.clone().json()) as { error?: unknown };
    return typeof corpo?.error === 'string' && corpo.error ? corpo.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Adapter REST de referência — implementa o contrato mapeado 1:1 nos
 * endpoints de docs/backend-contract.md O host normalmente só precisa
 * de `baseUrl` + `headers`; casos fora do padrão escrevem o próprio adapter.
 */
export class RestChatAdapter implements ChatDataAdapter {
  search?: (
    query: string,
    options?: { conversationId?: string },
  ) => Promise<ChatMessage[]>;

  uploadAttachment?: (file: File) => Promise<ChatAttachment>;

  exportConversation?: (
    conversationId: string,
    format: ChatExportFormat,
  ) => Promise<ChatExport>;

  markRead?: (conversationId: string, messageId: string) => Promise<void>;

  constructor(private readonly options: RestChatAdapterOptions) {
    // capabilities condicionais: método AUSENTE (não só falhando) quando o
    // servidor não tem o endpoint — assim a UI oculta o recurso
    if (options.searchEnabled) {
      this.search = async (query, searchOptions) => {
        const params = new URLSearchParams({ q: query });
        if (searchOptions?.conversationId) {
          params.set('conversationId', searchOptions.conversationId);
        }
        return this.request<ChatMessage[]>('GET', `/messages/search?${params}`);
      };
    }
    if (options.uploadEnabled) {
      this.uploadAttachment = async (file) => {
        const fetchImpl = this.options.fetchImpl ?? fetch;
        const body = new FormData();
        body.append('file', file, file.name);
        // multipart: SEM Content-Type manual (o browser põe o boundary)
        const response = await fetchImpl(`${this.options.baseUrl}/attachments`, {
          method: 'POST',
          headers: { ...this.options.headers?.() },
          body,
        });
        if (!response.ok) {
          throw new ChatApiError(
            `chat-api POST /attachments: HTTP ${response.status}`,
            response.status,
            await motivoDoServidor(response),
          );
        }
        return (await response.json()) as ChatAttachment;
      };
    }
    if (options.markReadEnabled) {
      // NÃO usa `request`: o recibo não tem resposta útil e `204 No Content`
      // é a resposta natural — `response.json()` explodiria em corpo vazio
      this.markRead = async (conversationId, messageId) => {
        const fetchImpl = this.options.fetchImpl ?? fetch;
        const path = `/conversations/${encodeURIComponent(conversationId)}/read`;
        const response = await fetchImpl(`${this.options.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...this.options.headers?.() },
          body: JSON.stringify({ messageId }),
        });
        if (!response.ok) {
          throw new ChatApiError(
            `chat-api POST ${path}: HTTP ${response.status}`,
            response.status,
            await motivoDoServidor(response),
          );
        }
      };
    }
    if (options.exportEnabled) {
      this.exportConversation = async (conversationId, format) =>
        this.request<ChatExport>(
          'GET',
          `/conversations/${encodeURIComponent(conversationId)}/export?format=${format}`,
        );
    }
  }

  async load(): Promise<{ conversations: Conversation[] }> {
    const conversations = await this.request<Conversation[]>('GET', '/conversations');
    return { conversations };
  }

  async loadMessages(
    conversationId: string,
    options?: { before?: string; limit?: number },
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
    const params = new URLSearchParams();
    if (options?.before) params.set('before', options.before);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    const query = params.size ? `?${params}` : '';
    return this.request('GET', `/conversations/${encodeURIComponent(conversationId)}/messages${query}`);
  }

  async append(message: ChatMessage): Promise<ChatMessage> {
    return this.request(
      'POST',
      `/conversations/${encodeURIComponent(message.conversationId)}/messages`,
      message,
    );
  }

  async patch(message: ChatMessage): Promise<ChatMessage> {
    return this.request('PATCH', `/messages/${encodeURIComponent(message.id)}`, message);
  }

  async saveConversation(conversation: Conversation): Promise<Conversation> {
    return this.request(
      'PUT',
      `/conversations/${encodeURIComponent(conversation.id)}`,
      conversation,
    );
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${this.options.baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...this.options.headers?.(),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      throw new ChatApiError(
        `chat-api ${method} ${path}: HTTP ${response.status}`,
        response.status,
        await motivoDoServidor(response),
      );
    }
    return (await response.json()) as T;
  }
}
