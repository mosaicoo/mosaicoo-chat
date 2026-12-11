/*
 * @mosaicoo/chat — entry primário: re-exporta o caminho comum (core + ui).
 *
 * Consumidores headless usam '@mosaicoo/chat/core'; integrações de
 * persistência/tempo real usam '@mosaicoo/chat/adapters'.
 */

export * from '@mosaicoo/chat/core';
export * from '@mosaicoo/chat/ui';
