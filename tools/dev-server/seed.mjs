/**
 * Seed do servidor de referência — MESMAS conversas do playground em modo
 * memória, para as duas execuções (`?backend=1` ou não) ficarem visualmente
 * idênticas e o E2E poder comparar.
 */
const NAMES = {
  'u-lucas': 'Lucas Andrade',
  'u-rafael': 'Rafael Moreira',
  'u-beatriz': 'Beatriz Nunes (Coordenadora)',
  'u-ai': 'Assistente Mosaicoo',
};

export const ASSISTANT_ID = 'u-ai';

const CONVERSATIONS = [
  {
    id: 'c-produto',
    kind: 'channel',
    title: 'Grupo · Central de Conversas',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'owner', presence: 'online' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member', presence: 'online' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'admin', presence: 'away' },
    ],
  },
  {
    id: 'dm-rafael',
    kind: 'dm',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], presence: 'online' },
      { id: 'u-rafael', name: NAMES['u-rafael'], presence: 'online' },
    ],
  },
  {
    id: 'avisos',
    kind: 'channel',
    title: 'Avisos da Coordenação',
    broadcast: true,
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'member' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'owner' },
    ],
  },
  {
    id: 'ai-assistente',
    kind: 'ai',
    title: 'Assistente Mosaicoo',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'] },
      { id: 'u-rafael', name: NAMES['u-rafael'] },
      { id: 'u-ai', name: NAMES['u-ai'], presence: 'online' },
    ],
  },
  {
    // grupo de setor: alvo do disparo feito por TELAS OPERACIONAIS, sem
    // nenhuma UI de chat montada (docs/integration-guide.md)
    id: 'fin-operacoes',
    kind: 'channel',
    title: 'Financeiro · Operações',
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'admin' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'owner' },
      { id: 'u-rafael', name: NAMES['u-rafael'], role: 'member' },
    ],
  },
  {
    id: 'th-kanban-card-482',
    kind: 'entity-thread',
    title: 'Cartão · Proposta #482',
    entityRef: { product: 'kanban', entityId: 'card-482', label: 'Proposta #482' },
    participants: [
      { id: 'u-lucas', name: NAMES['u-lucas'], role: 'member' },
      { id: 'u-beatriz', name: NAMES['u-beatriz'], role: 'member' },
    ],
  },
];

const MESSAGES = [
  {
    id: 'm1',
    conversationId: 'c-produto',
    authorId: 'u-rafael',
    text: 'Boa tarde, equipe!\nO relatório do trimestre está pronto, com o histórico completo das vendas e as planilhas anexas.',
    createdAt: '2026-08-08T16:58:00-03:00',
    status: 'read',
  },
  {
    id: 'm2',
    conversationId: 'c-produto',
    authorId: 'u-beatriz',
    text: 'Ótimo. Inclui também o campo de pesquisa de satisfação?',
    createdAt: '2026-08-08T17:17:00-03:00',
    editedAt: '2026-08-08T17:17:40-03:00',
    status: 'read',
  },
  {
    id: 'm3',
    conversationId: 'c-produto',
    authorId: 'u-lucas',
    text: 'Incluo ainda hoje?',
    createdAt: '2026-08-08T17:34:00-03:00',
    status: 'read',
    replyToId: 'm1',
  },
  {
    id: 'm4',
    conversationId: 'c-produto',
    authorId: 'u-beatriz',
    text: 'Pode incluir, sim.',
    createdAt: '2026-08-08T17:35:00-03:00',
    status: 'read',
    reactions: [{ emoji: '👍', participantIds: ['u-rafael'] }],
  },
  {
    id: 'd1',
    conversationId: 'dm-rafael',
    authorId: 'u-rafael',
    text: 'Lucas, conseguiu ver a proposta que te mandei?',
    createdAt: '2026-08-09T09:12:00-03:00',
    status: 'read',
  },
  {
    id: 'a1',
    conversationId: 'avisos',
    authorId: 'u-beatriz',
    text: 'Reunião de alinhamento quinta, 10h. Presença obrigatória.',
    createdAt: '2026-08-09T08:00:00-03:00',
    status: 'read',
  },
  {
    id: 't1',
    conversationId: 'th-kanban-card-482',
    authorId: 'u-beatriz',
    text: 'A proposta #482 depende do desconto aprovado?',
    createdAt: '2026-08-09T14:20:00-03:00',
    status: 'read',
  },
];

export function seed(db) {
  if (!db.isEmpty()) return false;
  for (const conversation of CONVERSATIONS) db.saveConversation(conversation);
  for (const message of MESSAGES) db.appendMessage(message);
  return true;
}
