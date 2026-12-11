import { InjectionToken, Provider } from '@angular/core';

/**
 * Todos os TEXTOS da camada ui. O default é pt-BR; o host troca o idioma
 * inteiro ou só algumas chaves com `provideChatLabels(...)`. Strings
 * parametrizadas são funções — type-safe e sem mini-engine de template.
 */
export interface ChatUiLabels {
  // mensagem (bolha)
  deletedMessage: string;
  edited: string;
  forwarded: string;
  failed: string;
  // composer
  editing: string;
  replyingTo: (name: string) => string;
  cancelEdit: string;
  cancelReply: string;
  messagePlaceholder: string;
  writeMessage: string;
  attachFile: string;
  recordAudio: string;
  stopRecording: string;
  // barra de gravação
  recordingBar: string;
  cancelRecording: string;
  pauseRecording: string;
  resumeRecording: string;
  playPreview: string;
  stopPreview: string;
  send: string;
  mentionParticipant: string;
  // lista de conversas
  emptyList: string;
  searchListPlaceholder: string;
  sectionConversations: string;
  sectionMessages: string;
  searchNothingFound: string;
  searching: string;
  clearSearch: string;
  broadcastChannel: string;
  pinned: string;
  attachment: string;
  // painel de conversa
  selectConversation: string;
  emptyConversation: string;
  loadOlder: string;
  readOnlyNotice: string;
  archivedNotice: string;
  broadcastNotice: string;
  typing: (name: string) => string;
  online: string;
  away: string;
  participants: (count: number) => string;
  broadcastSubtitle: (count: number) => string;
  archivedChip: string;
  pinToTop: string;
  unpinFromTop: string;
  conversationFiles: string;
  conversationOptions: string;
  rename: string;
  archive: string;
  unarchive: string;
  renameInputLabel: string;
  reply: string;
  forwardAction: string;
  react: string;
  edit: string;
  remove: string;
  resend: string;
  forwardTo: string;
  cancel: string;
  removeAttachment: string;
  /** Recusa ANTES do upload: nome do arquivo + o teto, para ficar claro. */
  attachmentTooLarge: (name: string, limit: string) => string;
  /** Transcrição de áudio (capability `transcribeAudio`). */
  transcribe: string;
  transcribing: string;
  transcribeFailed: string;
  /** Texto acima do teto do servidor — o número dito por extenso. */
  messageTooLong: (limit: number) => string;
  attachmentFailed: (name: string) => string;
  pinLimitReached: string;
  renameFailed: string;
  noFiles: string;
  searchInConversation: string;
  searchInConversationPlaceholder: string;
  // IA
  summarize: string;
  summarizing: string;
  summaryTitle: string;
  closeSummary: string;
  summaryFailed: string;
  // workspace
  paneShrink: string;
  paneGrow: string;
  paneClose: string;
  emptyWorkspace: string;
  // busca
  searchMessagesPlaceholder: string;
  searchNoMessages: string;
  // avisos (sino/lista de notificações)
  notificationsTitle: string;
  noNotifications: string;
  markAllRead: string;
  mentionedYou: string;
  chatNotifications: string;
  // participantes
  participantsTitle: string;
  addParticipant: string;
  removeParticipant: string;
  leaveConversation: string;
  roleOwner: string;
  roleAdmin: string;
  roleMember: string;
  /** Rótulo acessível do seletor de papel de UM participante. */
  roleOf: (name: string) => string;
  participantActionFailed: string;
  you: string;
  // atendimento (widget embutido em site de terceiro)
  supportTitle: string;
  openSupport: string;
  closeSupport: string;
  // exportação
  exportMarkdown: string;
  exportJson: string;
  exporting: string;
  exportReady: (filename: string) => string;
  exportFailed: string;
  /** Reserva quando a conversa não tem título (o core não tem idioma). */
  unnamedConversation: string;
  /** Reserva quando o autor não está na lista de participantes. */
  unknownAuthor: string;
  // tela (barra de ações + seletor de pessoas)
  newConversation: string;
  newGroup: string;
  showArchived: string;
  /** Estado ATUAL do modo, não a ação (o botão diz onde você está). */
  multiConversation: string;
  singleConversation: string;
  multiConversationHint: string;
  groupNamePlaceholder: string;
  searchPeoplePlaceholder: string;
  noPeople: string;
  peopleSearchFailed: string;
  create: string;
  close: string;
  /** Reserva quando o grupo é criado sem nome. */
  untitledGroup: string;
  // paleta de tipos de conversa (só ícones: estes textos são o rótulo
  // acessível e a dica)
  kindRailTitle: string;
  kindAll: string;
  kindDm: string;
  kindGroup: string;
  kindBroadcast: string;
  kindSupport: string;
  kindAi: string;
  kindEntity: string;
  unreadCount: (count: number) => string;
  // menu de ações da mensagem
  messageActions: string;
  copy: string;
  copied: string;
  confirmDeleteMessage: string;
  confirm: string;
  // separador de dia na conversa
  today: string;
  yesterday: string;
  // silenciar
  mute: string;
  unmute: string;
  mutedChip: string;
  // barra da tela (chip de filtro + segmented)
  archivedFilter: string;
  layoutMode: string;
  /** Celular: caminho de volta da conversa para a lista. */
  backToList: string;
  // visualizador de imagem
  openImage: (name: string) => string;
  imageViewer: string;
  downloadImage: string;
  downloadFailed: string;
  previousImage: string;
  nextImage: string;
  imagePosition: (index: number, total: number) => string;
}

export const MCH_LABELS_PTBR: ChatUiLabels = {
  deletedMessage: 'Mensagem apagada',
  edited: 'editada',
  forwarded: 'Encaminhada',
  failed: 'falhou',
  editing: 'Editando',
  replyingTo: (name) => `Respondendo ${name}`,
  cancelEdit: 'Cancelar edição',
  cancelReply: 'Cancelar resposta',
  messagePlaceholder: 'Mensagem…',
  writeMessage: 'Escrever mensagem',
  attachFile: 'Anexar arquivo',
  recordAudio: 'Gravar áudio',
  stopRecording: 'Parar gravação',
  recordingBar: 'Gravando áudio',
  cancelRecording: 'Descartar gravação',
  pauseRecording: 'Pausar gravação',
  resumeRecording: 'Continuar gravando',
  playPreview: 'Ouvir o que foi gravado',
  stopPreview: 'Parar a reprodução',
  send: 'Enviar',
  mentionParticipant: 'Mencionar participante',
  emptyList: 'Nenhuma conversa ainda.',
  searchListPlaceholder: 'Buscar conversas e mensagens…',
  sectionConversations: 'Conversas',
  sectionMessages: 'Mensagens',
  searchNothingFound: 'Nenhuma conversa ou mensagem encontrada.',
  searching: 'Buscando…',
  clearSearch: 'Limpar busca',
  broadcastChannel: 'canal de avisos',
  pinned: 'fixada',
  attachment: 'Anexo',
  selectConversation: 'Selecione uma conversa.',
  emptyConversation: 'Sem mensagens — comece a conversa.',
  loadOlder: 'Carregar mensagens anteriores',
  readOnlyNotice: 'Somente leitura.',
  archivedNotice: 'Conversa arquivada.',
  broadcastNotice: 'Somente administradores publicam neste canal.',
  typing: (name) => `${name} está digitando…`,
  online: 'online',
  away: 'ausente',
  participants: (count) => `${count} participantes`,
  broadcastSubtitle: (count) => `canal de avisos · ${count} participantes`,
  archivedChip: 'arquivada',
  pinToTop: 'Fixar no topo',
  unpinFromTop: 'Desafixar do topo',
  conversationFiles: 'Arquivos da conversa',
  conversationOptions: 'Opções da conversa',
  rename: 'Renomear',
  archive: 'Arquivar',
  unarchive: 'Desarquivar',
  renameInputLabel: 'Novo nome da conversa',
  reply: 'Responder',
  forwardAction: 'Encaminhar',
  react: 'Reagir',
  edit: 'Editar',
  remove: 'Apagar',
  resend: 'Reenviar',
  forwardTo: 'Encaminhar para:',
  cancel: 'Cancelar',
  removeAttachment: 'Remover anexo',
  attachmentTooLarge: (name, limit) => `${name} passa do limite de ${limit}.`,
  transcribe: 'Transcrever',
  transcribing: 'Transcrevendo…',
  transcribeFailed: 'Não deu para transcrever. Tentar de novo',
  messageTooLong: (limit) =>
    `Mensagem longa demais: o limite é de ${limit.toLocaleString('pt-BR')} caracteres.`,
  attachmentFailed: (name) => `Não foi possível enviar ${name}.`,
  pinLimitReached: 'Limite de conversas fixadas atingido.',
  renameFailed: 'Não foi possível renomear.',
  noFiles: 'Nenhum arquivo nesta conversa ainda.',
  searchInConversation: 'Buscar nesta conversa',
  searchInConversationPlaceholder: 'Buscar nesta conversa…',
  summarize: 'Resumir conversa',
  summarizing: 'Resumindo…',
  summaryTitle: 'Resumo',
  closeSummary: 'Fechar resumo',
  summaryFailed: 'Não foi possível resumir agora.',
  paneShrink: 'Diminuir',
  paneGrow: 'Aumentar',
  paneClose: 'Fechar',
  emptyWorkspace: 'Nenhuma conversa aberta — escolha uma na lista.',
  searchMessagesPlaceholder: 'Buscar mensagens…',
  searchNoMessages: 'Nenhuma mensagem encontrada.',
  notificationsTitle: 'Mensagens',
  noNotifications: 'Nenhuma mensagem pendente.',
  markAllRead: 'Marcar todas como lidas',
  mentionedYou: 'mencionou você',
  chatNotifications: 'Mensagens do chat',
  participantsTitle: 'Participantes',
  addParticipant: 'Adicionar participante',
  removeParticipant: 'Remover da conversa',
  leaveConversation: 'Sair da conversa',
  roleOwner: 'Dono',
  roleAdmin: 'Admin',
  roleMember: 'Membro',
  roleOf: (name: string) => `Papel de ${name}`,
  participantActionFailed: 'Não foi possível concluir a alteração.',
  you: 'você',
  supportTitle: 'Atendimento',
  openSupport: 'Abrir atendimento',
  closeSupport: 'Fechar atendimento',
  exportMarkdown: 'Exportar histórico (.md)',
  exportJson: 'Exportar histórico (.json)',
  exporting: 'Preparando a exportação…',
  exportReady: (filename: string) => `Exportado: ${filename}`,
  exportFailed: 'Não foi possível exportar.',
  unnamedConversation: 'Conversa',
  unknownAuthor: 'Alguém',
  newConversation: 'Nova conversa',
  newGroup: 'Novo grupo',
  showArchived: 'Mostrar arquivadas',
  multiConversation: 'Várias conversas',
  singleConversation: 'Uma conversa',
  multiConversationHint: 'Abrir conversas lado a lado',
  groupNamePlaceholder: 'Nome do grupo',
  searchPeoplePlaceholder: 'Buscar pessoas…',
  noPeople: 'Ninguém encontrado.',
  peopleSearchFailed: 'Não foi possível buscar pessoas.',
  create: 'Criar',
  close: 'Fechar',
  untitledGroup: 'Grupo sem nome',
  kindRailTitle: 'Tipos de conversa',
  kindAll: 'Tudo',
  kindDm: 'Diretas',
  kindGroup: 'Grupos',
  kindBroadcast: 'Avisos',
  kindSupport: 'Atendimento',
  kindAi: 'Assistente',
  kindEntity: 'Vinculadas',
  unreadCount: (count: number) => `${count} não lida${count === 1 ? '' : 's'}`,
  messageActions: 'Opções da mensagem',
  copy: 'Copiar',
  copied: 'Copiado',
  confirmDeleteMessage: 'Apagar esta mensagem?',
  confirm: 'Apagar',
  today: 'Hoje',
  yesterday: 'Ontem',
  mute: 'Silenciar',
  unmute: 'Reativar avisos',
  mutedChip: 'silenciada',
  archivedFilter: 'Arquivadas',
  layoutMode: 'Modo de exibição',
  backToList: 'Conversas',
  openImage: (name: string) => `Ampliar imagem ${name}`,
  imageViewer: 'Visualizador de imagem',
  downloadImage: 'Baixar imagem',
  downloadFailed: 'Não foi possível baixar a imagem.',
  previousImage: 'Imagem anterior',
  nextImage: 'Próxima imagem',
  imagePosition: (index: number, total: number) => `${index} de ${total}`,
};

export const MCH_LABELS_EN: ChatUiLabels = {
  deletedMessage: 'Message deleted',
  edited: 'edited',
  forwarded: 'Forwarded',
  failed: 'failed',
  editing: 'Editing',
  replyingTo: (name) => `Replying to ${name}`,
  cancelEdit: 'Cancel edit',
  cancelReply: 'Cancel reply',
  messagePlaceholder: 'Message…',
  writeMessage: 'Write a message',
  attachFile: 'Attach file',
  recordAudio: 'Record audio',
  stopRecording: 'Stop recording',
  recordingBar: 'Recording audio',
  cancelRecording: 'Discard recording',
  pauseRecording: 'Pause recording',
  resumeRecording: 'Resume recording',
  playPreview: 'Play what was recorded',
  stopPreview: 'Stop playback',
  send: 'Send',
  mentionParticipant: 'Mention participant',
  emptyList: 'No conversations yet.',
  searchListPlaceholder: 'Search conversations and messages…',
  sectionConversations: 'Conversations',
  sectionMessages: 'Messages',
  searchNothingFound: 'No conversation or message found.',
  searching: 'Searching…',
  clearSearch: 'Clear search',
  broadcastChannel: 'announcement channel',
  pinned: 'pinned',
  attachment: 'Attachment',
  selectConversation: 'Select a conversation.',
  emptyConversation: 'No messages — start the conversation.',
  loadOlder: 'Load older messages',
  readOnlyNotice: 'Read only.',
  archivedNotice: 'Conversation archived.',
  broadcastNotice: 'Only admins can post in this channel.',
  typing: (name) => `${name} is typing…`,
  online: 'online',
  away: 'away',
  participants: (count) => `${count} participants`,
  broadcastSubtitle: (count) => `announcement channel · ${count} participants`,
  archivedChip: 'archived',
  pinToTop: 'Pin to top',
  unpinFromTop: 'Unpin from top',
  conversationFiles: 'Conversation files',
  conversationOptions: 'Conversation options',
  rename: 'Rename',
  archive: 'Archive',
  unarchive: 'Unarchive',
  renameInputLabel: 'New conversation name',
  reply: 'Reply',
  forwardAction: 'Forward',
  react: 'React',
  edit: 'Edit',
  remove: 'Delete',
  resend: 'Resend',
  forwardTo: 'Forward to:',
  cancel: 'Cancel',
  removeAttachment: 'Remove attachment',
  attachmentTooLarge: (name, limit) => `${name} is over the ${limit} limit.`,
  transcribe: 'Transcribe',
  transcribing: 'Transcribing…',
  transcribeFailed: 'Could not transcribe. Try again',
  messageTooLong: (limit) => `Message too long: the limit is ${limit.toLocaleString('en')} characters.`,
  attachmentFailed: (name) => `Could not upload ${name}.`,
  pinLimitReached: 'Pinned conversations limit reached.',
  renameFailed: 'Could not rename.',
  noFiles: 'No files in this conversation yet.',
  searchInConversation: 'Search in this conversation',
  searchInConversationPlaceholder: 'Search in this conversation…',
  summarize: 'Summarize conversation',
  summarizing: 'Summarizing…',
  summaryTitle: 'Summary',
  closeSummary: 'Close summary',
  summaryFailed: 'Could not summarize right now.',
  paneShrink: 'Shrink',
  paneGrow: 'Grow',
  paneClose: 'Close',
  emptyWorkspace: 'No conversation open — pick one from the list.',
  searchMessagesPlaceholder: 'Search messages…',
  searchNoMessages: 'No messages found.',
  notificationsTitle: 'Messages',
  noNotifications: 'No pending messages.',
  markAllRead: 'Mark all as read',
  mentionedYou: 'mentioned you',
  chatNotifications: 'Chat messages',
  participantsTitle: 'Participants',
  addParticipant: 'Add participant',
  removeParticipant: 'Remove from conversation',
  leaveConversation: 'Leave conversation',
  roleOwner: 'Owner',
  roleAdmin: 'Admin',
  roleMember: 'Member',
  roleOf: (name: string) => `${name}'s role`,
  participantActionFailed: 'Could not apply the change.',
  you: 'you',
  supportTitle: 'Support',
  openSupport: 'Open support chat',
  closeSupport: 'Close support chat',
  exportMarkdown: 'Export history (.md)',
  exportJson: 'Export history (.json)',
  exporting: 'Preparing export…',
  exportReady: (filename: string) => `Exported: ${filename}`,
  exportFailed: 'Could not export.',
  unnamedConversation: 'Conversation',
  unknownAuthor: 'Someone',
  newConversation: 'New conversation',
  newGroup: 'New group',
  showArchived: 'Show archived',
  multiConversation: 'Multiple conversations',
  singleConversation: 'Single conversation',
  multiConversationHint: 'Open conversations side by side',
  groupNamePlaceholder: 'Group name',
  searchPeoplePlaceholder: 'Search people…',
  noPeople: 'Nobody found.',
  peopleSearchFailed: 'Could not search people.',
  create: 'Create',
  close: 'Close',
  untitledGroup: 'Untitled group',
  kindRailTitle: 'Conversation types',
  kindAll: 'All',
  kindDm: 'Direct',
  kindGroup: 'Groups',
  kindBroadcast: 'Announcements',
  kindSupport: 'Support',
  kindAi: 'Assistant',
  kindEntity: 'Linked',
  unreadCount: (count: number) => `${count} unread`,
  messageActions: 'Message options',
  copy: 'Copy',
  copied: 'Copied',
  confirmDeleteMessage: 'Delete this message?',
  confirm: 'Delete',
  today: 'Today',
  yesterday: 'Yesterday',
  mute: 'Mute',
  unmute: 'Unmute',
  mutedChip: 'muted',
  archivedFilter: 'Archived',
  layoutMode: 'Layout mode',
  backToList: 'Conversations',
  openImage: (name: string) => `Open image ${name}`,
  imageViewer: 'Image viewer',
  downloadImage: 'Download image',
  downloadFailed: 'Could not download the image.',
  previousImage: 'Previous image',
  nextImage: 'Next image',
  imagePosition: (index: number, total: number) => `${index} of ${total}`,
};

/** Textos da UI; default pt-BR — troque com `provideChatLabels(...)`. */
export const MCH_LABELS = new InjectionToken<ChatUiLabels>('MCH_LABELS', {
  providedIn: 'root',
  factory: () => MCH_LABELS_PTBR,
});

/**
 * Provider de idioma do host: um conjunto completo (`MCH_LABELS_EN`) ou um
 * override parcial em cima de outra base.
 *
 *   providers: [provideChatLabels(MCH_LABELS_EN)]
 *   providers: [provideChatLabels({ send: 'Mandar' })]
 */
export function provideChatLabels(
  labels: Partial<ChatUiLabels>,
  base: ChatUiLabels = MCH_LABELS_PTBR,
): Provider {
  return { provide: MCH_LABELS, useValue: { ...base, ...labels } };
}
