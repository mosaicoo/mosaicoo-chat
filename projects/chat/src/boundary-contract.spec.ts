import { describe, expect, it } from 'vitest';

import { createChat, createNotificationFeed } from '@mosaicoo/chat/core';

/**
 * Guard-rail da FRONTEIRA — o que atravessa de um host para uma UI que pode
 * estar em OUTRA cópia do pacote.
 *
 * Por que existe: quando a `ui` vem de outro bundle (um micro-frontend), o
 * host importa `core`+`adapters` do npm e esse bundle leva a própria cópia
 * da `/ui` (docs/integration-guide.md). É um arranjo legítimo — deixa a `ui` subir
 * sozinha — mas ele cria um risco que NENHUM build pega: com host em 0.3 e o bundle da `ui` em
 * 0.5, quem chama `engine.execute(...)` é código de uma versão sobre um
 * objeto criado por outra. Se a FORMA do motor mudar, quebra em runtime, no
 * cliente.
 *
 * O `api-surface.spec.ts` congela os NOMES exportados; este congela a
 * SUPERFÍCIE DE CHAMADA dos objetos que cruzam a fronteira: métodos e
 * aridade. Quebrou? Então mudou o contrato entre versões:
 *
 *   1. se foi intencional, atualize o snapshot NO MESMO commit e trate o
 *      semver na release (é mudança BREAKING para hosts federados);
 *   2. se não foi, corrija — nenhum consumidor federado sobreviveria.
 *
 * Aridade importa: `execute(command)` virando `execute(command, options)`
 * ainda passa em TypeScript no lado novo e quebra o lado antigo.
 */

/**
 * O contrato é o MÍNIMO EXIGIDO, não um inventário.
 *
 * `private` do TypeScript não existe em runtime: o protótipo do motor expõe
 * ~27 métodos (todos os handlers de comando). Congelar a lista inteira
 * quebraria o teste a cada refactor interno e ensinaria a atualizar o
 * snapshot no automático — que é o oposto de um guard-rail. Aqui só entra o
 * que a UI de outra cópia realmente chama; renomear interno é livre,
 * mexer no que atravessa não é.
 */
function expectContract(actual: string[], required: string[]): void {
  expect(actual).toEqual(expect.arrayContaining(required));
}

/** Métodos próprios do objeto (protótipo) + aridade, ordenado. */
function callSurface(target: object): string[] {
  const proto = Object.getPrototypeOf(target) as object;
  return Object.getOwnPropertyNames(proto)
    .filter((name) => name !== 'constructor')
    .filter((name) => {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name);
      return typeof descriptor?.value === 'function';
    })
    .map((name) => `${name}/${(proto as Record<string, () => void>)[name].length}`)
    .sort();
}

/** Funções expostas num objeto simples (o `query` do motor). */
function fieldSurface(target: Record<string, unknown>): string[] {
  return Object.keys(target)
    .filter((key) => typeof target[key] === 'function')
    .map((key) => `${key}/${(target[key] as () => void).length}`)
    .sort();
}

const engine = () =>
  createChat({
    currentUserId: 'me',
    conversations: [
      {
        id: 'c1',
        kind: 'dm',
        participants: [
          { id: 'me', name: 'Eu' },
          { id: 'ana', name: 'Ana' },
        ],
      },
    ],
  });

describe('contrato de fronteira (host × UI federada em outra cópia)', () => {
  it('ChatEngine — métodos e aridade', () => {
    expectContract(callSurface(engine()), [
      'destroy/0',
      'execute/1', // virar execute/2 quebra todo host de versão anterior
      'on/2',
      'subscribe/1',
    ]);
  });

  it('ChatEngine.state é um getter (a UI lê, nunca chama)', () => {
    const proto = Object.getPrototypeOf(engine()) as object;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'state');
    expect(typeof descriptor?.get).toBe('function');
    expect(descriptor?.set).toBeUndefined();
  });

  it('ChatEngine.query — o que a UI consulta', () => {
    expectContract(fieldSurface(engine().query as unknown as Record<string, unknown>), [
      'conversation/1',
      'messagesOf/1',
      'unreadTotal/0',
    ]);
  });

  it('NotificationFeed — métodos e aridade (o sino do host)', () => {
    expectContract(callSurface(createNotificationFeed(engine())), [
      'clearConversation/1',
      'destroy/0',
      'dismiss/1',
      'dismissAll/0',
      'subscribe/1',
    ]);
  });

  it('o estado atravessa como DADO simples (nada de instância a preservar)', () => {
    const chat = engine();
    // se o snapshot virasse classe, `structuredClone` deixaria de bastar e
    // a UI de outra cópia passaria a depender de identidade
    expect(Object.getPrototypeOf(chat.state)).toBe(Object.prototype);
    expect(() => structuredClone(chat.state)).not.toThrow();
  });
});
