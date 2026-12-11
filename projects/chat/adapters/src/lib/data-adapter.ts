import { ChatAttachment, ChatMessage, Conversation } from '@mosaicoo/chat/core';

/**
 * Contrato de PERSISTÊNCIA (docs/backend-contract.md).
 *
 * A lib NUNCA persiste nada por conta própria: todo dado entra e sai pelo
 * adapter que o host fornece, já contextualizado (URL/credenciais do espaço
 * corrente — a lib não conhece tenant). Fluxo otimista: aplica local →
 * `append/patch` → rollback automático se rejeitado.
 */
export interface ChatDataAdapter {
  /** Carga inicial: conversas visíveis ao usuário corrente. */
  load(): Promise<{ conversations: Conversation[] }>;

  /**
   * Histórico paginado de uma conversa, do mais recente para o mais antigo.
   * `before` = id da mensagem mais antiga já carregada (cursor).
   */
  loadMessages(
    conversationId: string,
    options?: { before?: string; limit?: number },
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean }>;

  /** Persiste uma mensagem nova; resolve com a versão canônica do servidor. */
  append(message: ChatMessage): Promise<ChatMessage>;

  /** Persiste uma alteração (edição, reação, status, tombstone de apagada). */
  patch(message: ChatMessage): Promise<ChatMessage>;

  /**
   * Busca no histórico. Full-text é responsabilidade do back-end do host;
   * adapters sem essa capacidade simplesmente não a implementam, e a UI fica
   * só com a busca local.
   */
  search?(query: string, options?: { conversationId?: string }): Promise<ChatMessage[]>;

  /**
   * Persiste mudança estrutural de conversa: criação, arquivamento, título,
   * participantes, papéis. Capability opcional — sem ela o binder não
   * persiste conversas (ficam só na sessão).
   */
  saveConversation?(conversation: Conversation): Promise<Conversation>;

  /**
   * Recibo de LEITURA: o usuário corrente leu até `messageId` (a última
   * mensagem carregada da conversa no momento).
   *
   * Sem esta capability o `markRead` zera o contador só na SESSÃO — o
   * servidor não fica sabendo e o badge volta no próximo carregamento
   * (docs/backend-contract.md). É também a origem natural do evento `read` do canal,
   * que acende o ✓✓ para o autor nas outras sessões.
   *
   * O binder chama no máximo uma vez por mensagem nova lida: reabrir a
   * conversa sem novidade não gera requisição.
   */
  markRead?(conversationId: string, messageId: string): Promise<void>;

  /**
   * Sobe um arquivo e devolve o anexo pronto para referenciar na mensagem (o
   * back-end armazena; a lib só consome a `url`). Capability opcional: sem ela
   * a UI oculta anexar/gravar áudio. O upload acontece ANTES do send — a
   * mensagem referencia anexos prontos.
   */
  uploadAttachment?(file: File): Promise<ChatAttachment>;

  /**
   * Exporta o histórico COMPLETO de uma conversa, incluindo as mensagens
   * apagadas como lápide: exportação que esconde o que foi apagado não serve
   * para auditoria.
   *
   * Quem monta o arquivo é o BACK-END (é ele que tem o histórico inteiro,
   * não a janela carregada na sessão). Capability opcional: sem ela a UI
   * não oferece exportar.
   */
  exportConversation?(
    conversationId: string,
    format: ChatExportFormat,
  ): Promise<ChatExport>;
}

/** `json` para auditoria/reimportação; `md` para leitura humana. */
export type ChatExportFormat = 'json' | 'md';

export interface ChatExport {
  /** Nome sugerido pelo servidor (o host pode ignorar). */
  filename: string;
  mimeType: string;
  content: string;
}
