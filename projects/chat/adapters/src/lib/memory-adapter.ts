import { AttachmentKind, ChatAttachment, ChatMessage, Conversation } from '@mosaicoo/chat/core';

import { ChatDataAdapter, ChatExport, ChatExportFormat } from './data-adapter';
import { buildExport } from './export';

function kindOf(mimeType: string): AttachmentKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('audio/')) return 'audio';
  if (mimeType.startsWith('video/')) return 'video';
  return 'file';
}

/**
 * Adapter de referência EM MEMÓRIA — demos, testes e playground.
 *
 * Higiene de instância (docs/architecture.md): todo estado vive NA
 * instância; nada de módulo, nada de storage. Duas instâncias nunca se veem.
 */
export class MemoryChatAdapter implements ChatDataAdapter {
  private conversations: Conversation[];
  private messages: Map<string, ChatMessage[]>;
  private uploads = 0;
  private reads = new Map<string, string>();

  constructor(seed?: { conversations?: Conversation[]; messages?: ChatMessage[] }) {
    this.conversations = [...(seed?.conversations ?? [])];
    this.messages = new Map();
    for (const message of seed?.messages ?? []) {
      this.bucket(message.conversationId).push(message);
    }
  }

  async load(): Promise<{ conversations: Conversation[] }> {
    return { conversations: [...this.conversations] };
  }

  async loadMessages(
    conversationId: string,
    options?: { before?: string; limit?: number },
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean }> {
    const all = this.bucket(conversationId);
    let end = all.length;
    if (options?.before) {
      const index = all.findIndex((m) => m.id === options.before);
      if (index >= 0) end = index;
    }
    const limit = options?.limit ?? 50;
    const start = Math.max(0, end - limit);
    return { messages: all.slice(start, end), hasMore: start > 0 };
  }

  async append(message: ChatMessage): Promise<ChatMessage> {
    this.bucket(message.conversationId).push(message);
    return message;
  }

  async patch(message: ChatMessage): Promise<ChatMessage> {
    const all = this.bucket(message.conversationId);
    const index = all.findIndex((m) => m.id === message.id);
    if (index < 0) throw new Error(`mensagem não encontrada: ${message.id}`);
    all[index] = message;
    return message;
  }

  async search(
    query: string,
    options?: { conversationId?: string },
  ): Promise<ChatMessage[]> {
    const needle = query.toLocaleLowerCase();
    const scope = options?.conversationId
      ? [this.bucket(options.conversationId)]
      : [...this.messages.values()];
    return scope.flat().filter((m) => m.text?.toLocaleLowerCase().includes(needle));
  }

  /** Upload de demonstração: URL local do navegador (não persiste de
   * verdade — o adapter real devolve a URL do storage, docs/backend-contract.md). */
  async uploadAttachment(file: File): Promise<ChatAttachment> {
    this.uploads++;
    return {
      id: `att-${this.uploads}`,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      kind: kindOf(file.type),
      sizeBytes: file.size,
      ...(typeof URL !== 'undefined' && 'createObjectURL' in URL
        ? { url: URL.createObjectURL(file) }
        : {}),
    };
  }

  async saveConversation(conversation: Conversation): Promise<Conversation> {
    const index = this.conversations.findIndex((c) => c.id === conversation.id);
    if (index < 0) this.conversations.push(conversation);
    else this.conversations[index] = conversation;
    return conversation;
  }

  /**
   * Recibo de leitura de referência: guarda "até onde leu" por conversa.
   * Em memória isso não muda nada visível (não há outra sessão para
   * receber o ✓✓) — existe para o contrato ficar completo e para as demos
   * exercitarem o mesmo caminho do adapter real.
   */
  async markRead(conversationId: string, messageId: string): Promise<void> {
    this.reads.set(conversationId, messageId);
  }

  /** Última mensagem confirmada como lida, por conversa. */
  lastReadOf(conversationId: string): string | undefined {
    return this.reads.get(conversationId);
  }

  /**
   * Exportação de referência. Inclui as LÁPIDES: exportação que esconde o
   * que foi apagado não serve para auditoria.
   */
  async exportConversation(
    conversationId: string,
    format: ChatExportFormat,
  ): Promise<ChatExport> {
    const conversation = this.conversations.find((c) => c.id === conversationId);
    const messages = this.bucket(conversationId);
    return buildExport(conversationId, conversation, messages, format);
  }

  private bucket(conversationId: string): ChatMessage[] {
    let list = this.messages.get(conversationId);
    if (!list) {
      list = [];
      this.messages.set(conversationId, list);
    }
    return list;
  }
}
