import { ChatMessage, Conversation } from '@mosaicoo/chat/core';

import { ChatExport, ChatExportFormat } from './data-adapter';

/**
 * Monta o arquivo de exportação de uma conversa.
 *
 * Referência para quem implementa o back-end: o formato é simples de
 * propósito (auditoria precisa ser legível daqui a anos, não elegante).
 * Duas regras que NÃO podem mudar:
 *
 * 1. **Lápide aparece.** Mensagem apagada entra como apagada, com autor e
 *    horário — exportação que esconde o que foi apagado não serve para
 *    auditoria. O texto em si não existe mais (foi apagado de verdade).
 * 2. **Ordem cronológica**, sempre.
 */
export function buildExport(
  conversationId: string,
  conversation: Conversation | undefined,
  messages: readonly ChatMessage[],
  format: ChatExportFormat,
  generatedAt: string = new Date().toISOString(),
): ChatExport {
  const ordered = [...messages].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const title = conversation?.title ?? conversationId;
  const slug = conversationId.replace(/[^a-zA-Z0-9_-]/g, '-');

  if (format === 'json') {
    return {
      filename: `${slug}.json`,
      mimeType: 'application/json',
      content: JSON.stringify(
        {
          exportedAt: generatedAt,
          conversation: conversation ?? { id: conversationId },
          messageCount: ordered.length,
          deletedCount: ordered.filter((m) => m.deletedAt).length,
          messages: ordered,
        },
        null,
        2,
      ),
    };
  }

  const nameOf = (id: string) =>
    conversation?.participants.find((p) => p.id === id)?.name ?? id;

  const lines = [
    `# ${title}`,
    '',
    `Exportado em ${generatedAt}`,
    `Mensagens: ${ordered.length} (apagadas: ${ordered.filter((m) => m.deletedAt).length})`,
    '',
  ];
  for (const message of ordered) {
    const author = nameOf(message.authorId);
    if (message.deletedAt) {
      lines.push(`- **${message.createdAt}** — ${author}: _(mensagem apagada em ${message.deletedAt})_`);
      continue;
    }
    const marks = [
      message.editedAt ? 'editada' : '',
      message.forwarded ? 'encaminhada' : '',
      message.attachments?.length ? `${message.attachments.length} anexo(s)` : '',
    ].filter(Boolean);
    const suffix = marks.length ? ` _(${marks.join(', ')})_` : '';
    lines.push(`- **${message.createdAt}** — ${author}: ${message.text ?? ''}${suffix}`);
  }

  return {
    filename: `${slug}.md`,
    mimeType: 'text/markdown',
    content: `${lines.join('\n')}\n`,
  };
}
