/*
 * @mosaicoo/chat/ui — camada visual Angular.
 *
 * Consome exclusivamente a API pública do core; nenhuma regra de negócio
 * vive aqui. Tema por design tokens `--mch-*` com fallback para os tokens
 * do design system do host — claro/escuro via [data-theme].
 *
 * Peças: tela, lista de conversas, workspace multi-conversa, painel,
 * composer, átomo de mensagem, busca, avisos e widget de atendimento.
 */

export * from './lib/shared/labels';
export * from './lib/message/format';
export * from './lib/message/mos-chat-message';
export * from './lib/composer/mos-chat-composer';
export * from './lib/list/mos-chat-conversation-list';
export * from './lib/panel/mos-chat-conversation-panel';
export * from './lib/workspace/mos-chat-workspace';
export * from './lib/screen/mos-chat-screen';
export * from './lib/support/mos-chat-support-widget';
export * from './lib/search/mos-chat-search';
export * from './lib/notifications/mos-chat-notification-list';
export * from './lib/notifications/mos-chat-notification-bell';
export * from './lib/notifications/desktop';
