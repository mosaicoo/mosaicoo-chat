import { ChatEngine, ChatMessage, Conversation } from '@mosaicoo/chat/core';

import { ChatDataAdapter } from './data-adapter';

/**
 * Fila SERIAL por entidade (mensagem ou conversa).
 *
 * O fluxo otimista dispara persistência em paralelo; sem ordem garantida,
 * uma resposta atrasada de uma operação ANTIGA sobrescreve o resultado de
 * uma mais nova (editar logo após enviar restaurava o texto anterior).
 * Encadear por id resolve a ordem e mantém o `previous` do rollback
 * coerente com o estado imediatamente anterior àquela operação.
 */
function createSerializer(): (key: string, task: () => Promise<void>) => void {
  const chains = new Map<string, Promise<void>>();
  return (key, task) => {
    const previous = chains.get(key);
    // sem fila = dispara JÁ (não adia a persistência por um microtask à toa);
    // com fila, entra atrás — roda mesmo se a anterior falhou.
    // O `catch` garante que a corrente nunca rejeita (nada de unhandled).
    const next = (previous ? previous.then(task, task) : task()).catch(() => undefined);
    chains.set(key, next);
    void next.then(() => {
      if (chains.get(key) === next) chains.delete(key);
    });
  };
}

/**
 * Liga o motor ao adapter de persistência — FLUXO OTIMISTA
 * (docs/architecture.md): o comando aplica local na hora; a
 * persistência corre atrás; rejeição vira rollback + `persist:error`.
 *
 * - send  → `append`; sucesso aplica a versão canônica do servidor
 *           (status 'sent' se o servidor não disser outra coisa);
 *           falha marca a mensagem como `failed` (reenvio na UI).
 * - edit/delete/react → `patch`; falha REVERTE para a versão anterior.
 *
 * Operações da MESMA entidade são serializadas, e o canônico nunca
 * atropela alteração local mais nova (§5.1): se o usuário mexeu na
 * mensagem enquanto a requisição corria, só os campos do servidor
 * (status/createdAt) são aceitos — o conteúdo local é preservado.
 *
 * Retorna o desligamento (para o destroy do host).
 */
export interface BindAdapterOptions {
  /**
   * Falha ao registrar o recibo de LEITURA (`adapter.markRead`).
   *
   * Não há rollback aqui: o contador local já zerou e reverter faria a
   * conversa "voltar a ter não-lidas" na cara do usuário que acabou de
   * lê-la. O binder apenas esquece o recibo — a próxima leitura tenta de
   * novo — e avisa por aqui.
   *
   * Default: `console.error` — falha de rede silenciosa é pior que ruído.
   */
  onReadError?: (error: unknown, conversationId: string) => void;
}

export function bindAdapter(
  engine: ChatEngine,
  adapter: ChatDataAdapter,
  options?: BindAdapterOptions,
): () => void {
  const offs: (() => void)[] = [];
  const enqueue = createSerializer();

  /** Referência ATUAL da mensagem (identidade é estável no store). */
  const currentOf = (message: ChatMessage): ChatMessage | undefined =>
    engine.query.messagesOf(message.conversationId).find((m) => m.id === message.id);

  /**
   * Aplica a versão do servidor respeitando alteração local mais nova.
   *
   * Status: servidor que ecoa 'sending' (ou não diz nada) não carrega
   * informação — no `append` isso vira 'sent' (persistiu); no `patch` a
   * regra é NUNCA REBAIXAR: um eco atrasado não pode devolver uma
   * mensagem já confirmada para 'sending'.
   */
  const applyCanonical = (sent: ChatMessage, canonical: ChatMessage, promote: boolean): void => {
    const current = currentOf(sent);
    const status =
      !canonical.status || canonical.status === 'sending'
        ? promote
          ? 'sent'
          : (current?.status ?? sent.status)
        : canonical.status;
    const message: ChatMessage =
      current && current !== sent
        ? // mudou desde o envio: aceita só o que é do servidor
          {
            ...current,
            ...(status ? { status } : {}),
            createdAt: canonical.createdAt ?? current.createdAt,
          }
        : { ...canonical, ...(status ? { status } : {}) };
    engine.execute({ type: 'applyRemote', event: { type: 'message-updated', message } });
  };

  offs.push(
    engine.on('after:send', (message) => {
      enqueue(message.id, () =>
        adapter
          .append(message)
          .then((canonical) => applyCanonical(message, canonical, true))
          .catch((error: unknown) => {
            engine.execute({
              type: 'markFailed',
              conversationId: message.conversationId,
              messageId: message.id,
              reason: String(error),
            });
          }),
      );
    }),
  );

  const persistPatch = ({ previous, next }: { previous: ChatMessage; next: ChatMessage }) => {
    enqueue(next.id, () =>
      adapter
        .patch(next)
        .then((canonical) => applyCanonical(next, canonical, false))
        .catch((error: unknown) => {
          // só desfaz se o estado local ainda for o que esta operação
          // produziu — nunca apaga alteração mais nova do usuário
          const current = currentOf(next);
          if (!current) return;
          engine.execute({
            type: 'revert',
            conversationId: previous.conversationId,
            message: current === next ? previous : current,
            reason: String(error),
          });
        }),
    );
  };
  offs.push(engine.on('after:edit', persistPatch));
  offs.push(engine.on('after:delete', persistPatch));
  offs.push(engine.on('after:react', persistPatch));

  // recibo de leitura: capability opcional (docs/backend-contract.md)
  if (adapter.markRead) {
    const markRead = adapter.markRead.bind(adapter);
    const onReadError =
      options?.onReadError ??
      ((error: unknown) => console.error('[mosaicoo/chat] falha no recibo de leitura', error));
    /** Último id confirmado por conversa — evita POST a cada reabertura. */
    const confirmado = new Map<string, string>();

    offs.push(
      engine.on('after:read', ({ conversationId }) => {
        const messages = engine.query.messagesOf(conversationId);
        const messageId = messages[messages.length - 1]?.id;
        // conversa vazia, ou reaberta sem novidade: nada a informar
        if (!messageId || confirmado.get(conversationId) === messageId) return;

        confirmado.set(conversationId, messageId);
        enqueue(`read:${conversationId}`, () =>
          markRead(conversationId, messageId).catch((error: unknown) => {
            // esquece para a próxima leitura tentar de novo
            if (confirmado.get(conversationId) === messageId) {
              confirmado.delete(conversationId);
            }
            onReadError(error, conversationId);
          }),
        );
      }),
    );
  }

  // mudança estrutural de conversa: persiste se o adapter tiver a
  // capability; rejeição REVERTE (criação rejeitada é removida)
  offs.push(
    engine.on('after:conversation', ({ change, previous, conversation }) => {
      if (!adapter.saveConversation) return;
      const save = adapter.saveConversation.bind(adapter);
      enqueue(conversation.id, () =>
        save(conversation)
          .then((canonical: Conversation) => {
            const current = engine.query.conversation(conversation.id);
            if (current && current !== conversation) return; // mudança local mais nova vence
            engine.execute({ type: 'upsertConversation', conversation: canonical });
          })
          .catch((error: unknown) => {
            const current = engine.query.conversation(conversation.id);
            if (change !== 'create' && current && current !== conversation) return;
            engine.execute({
              type: 'revertConversation',
              conversationId: conversation.id,
              ...(change === 'create' ? {} : { conversation: previous }),
              reason: String(error),
            });
          }),
      );
    }),
  );

  return () => {
    for (const off of offs) off();
  };
}

/**
 * Carrega uma página de histórico pelo adapter e ingere no motor
 * (paginação por cursor: `before` = mensagem mais antiga já carregada).
 */
export async function loadHistory(
  engine: ChatEngine,
  adapter: ChatDataAdapter,
  conversationId: string,
  options?: { before?: string; limit?: number },
): Promise<{ hasMore: boolean }> {
  const { messages, hasMore } = await adapter.loadMessages(conversationId, options);
  engine.execute({ type: 'ingest', conversationId, messages, position: 'older' });
  return { hasMore };
}
