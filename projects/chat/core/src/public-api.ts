/*
 * @mosaicoo/chat/core — núcleo HEADLESS do produto.
 *
 * Este entry point é TypeScript puro, com ZERO dependências — nada de
 * Angular, DOM, RxJS ou browser APIs. O guard-rail em
 * src/api-surface.spec.ts congela a superfície pública; mudanças aqui são
 * sempre deliberadas.
 */

export * from './lib/version';
export * from './lib/model/types';
export * from './lib/engine/commands';
export * from './lib/notifications/feed';
export { ChatEngine, createChat } from './lib/engine/engine';
export type {
  ChatEngineEvents,
  ConversationChange,
  CreateChatOptions,
} from './lib/engine/engine';
export type { ChatState } from './lib/state/store';
