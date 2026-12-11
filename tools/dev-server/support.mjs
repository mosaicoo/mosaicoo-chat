/**
 * Atendimento — sessão de suporte de um VISITANTE EXTERNO.
 *
 * O visitante não tem conta no tenant: ele chega pelo widget embutido no
 * site de um terceiro. O servidor cria a conversa `support` já com ele e
 * com a fila de atendimento, e devolve a identidade que o widget vai usar
 * dali em diante. Nenhum id de tenant atravessa o contrato da lib.
 *
 * Exportação e retenção também vivem aqui: NADA é apagado de verdade —
 * apagar é lápide, e a exportação mostra a lápide.
 */
import { randomUUID } from 'node:crypto';

/** Quem atende: no servidor real vem do papel do usuário no tenant. */
export const AGENTS = [
  { id: 'u-beatriz', name: 'Beatriz Nunes (Coordenadora)', role: 'owner' },
  { id: 'u-lucas', name: 'Lucas Andrade', role: 'admin' },
];

/**
 * Abre (ou reabre) a conversa de suporte de um visitante.
 * `visitorId` vindo do widget reaproveita a conversa — o visitante volta ao
 * site e continua de onde parou, sem login.
 */
export function openSupportSession(db, { name, visitorId, subject }) {
  if (visitorId) {
    const existing = db
      .listConversations()
      .find((c) => c.kind === 'support' && c.participants.some((p) => p.id === visitorId));
    if (existing) {
      return { conversation: existing, visitorId, resumed: true };
    }
  }

  const id = visitorId ?? `visitante-${randomUUID().slice(0, 8)}`;
  const visitorName = (name ?? '').trim() || 'Visitante';
  const conversation = db.saveConversation({
    id: `sup-${id}`,
    kind: 'support',
    title: `Atendimento · ${visitorName}`,
    ...(subject ? { entityRef: { product: 'site', entityId: id, label: subject } } : {}),
    participants: [
      { id, name: visitorName, role: 'member', presence: 'online' },
      ...AGENTS.map((agent) => ({ ...agent })),
    ],
  });
  return { conversation, visitorId: id, resumed: false };
}

/**
 * Exporta o histórico inteiro. `md` para ler, `json` para auditar.
 * Espelha `buildExport` do pacote (@mosaicoo/chat/adapters) — o formato é
 * do CONTRATO, não do servidor.
 */
export function exportConversation(db, conversationId, format = 'json') {
  const conversation = db.getConversation(conversationId);
  if (!conversation) return undefined;

  const messages = db.allMessages(conversationId);
  const generatedAt = new Date().toISOString();
  const slug = conversationId.replace(/[^a-zA-Z0-9_-]/g, '-');
  const deletedCount = messages.filter((m) => m.deletedAt).length;

  if (format === 'md') {
    const nameOf = (authorId) =>
      conversation.participants.find((p) => p.id === authorId)?.name ?? authorId;
    const lines = [
      `# ${conversation.title ?? conversationId}`,
      '',
      `Exportado em ${generatedAt}`,
      `Mensagens: ${messages.length} (apagadas: ${deletedCount})`,
      '',
      ...messages.map((message) =>
        message.deletedAt
          ? `- **${message.createdAt}** — ${nameOf(message.authorId)}: _(mensagem apagada em ${message.deletedAt})_`
          : `- **${message.createdAt}** — ${nameOf(message.authorId)}: ${message.text ?? ''}`,
      ),
    ];
    return {
      filename: `${slug}.md`,
      mimeType: 'text/markdown',
      content: `${lines.join('\n')}\n`,
    };
  }

  return {
    filename: `${slug}.json`,
    mimeType: 'application/json',
    content: JSON.stringify(
      {
        exportedAt: generatedAt,
        // política de RETENÇÃO: histórico total gravado. Apagar é lápide; nada
        // sai do banco. Um back-end com política diferente declara aqui o que
        // aplica.
        retention: { policy: 'keep-all', deletesAfterDays: null },
        conversation,
        messageCount: messages.length,
        deletedCount,
        messages,
      },
      null,
      2,
    ),
  };
}
