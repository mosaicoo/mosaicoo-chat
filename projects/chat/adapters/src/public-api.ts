/*
 * @mosaicoo/chat/adapters — contratos de integração (persistência/tempo real)
 * e adapters de referência.
 *
 * A lib NUNCA persiste nem abre conexão por conta própria: todo dado entra e
 * sai pelo adapter/transport que o host fornece, já contextualizado
 * (docs/backend-contract.md). WebSocket, SignalR e streaming de IA são
 * implementações de `ChatTransport` do lado do host.
 */

export * from './lib/data-adapter';
export * from './lib/export';
export * from './lib/transport';
export * from './lib/bind-adapter';
export * from './lib/bind-transport';
export * from './lib/memory-adapter';
export * from './lib/rest-adapter';
export * from './lib/ws-transport';
