import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ChatMessage, Conversation, createChat } from '@mosaicoo/chat/core';

import { MosChatSearch } from './mos-chat-search';

const conversations: Conversation[] = [
  {
    id: 'c1',
    kind: 'channel',
    title: 'Financeiro',
    participants: [
      { id: 'me', name: 'Eu', role: 'member' },
      { id: 'ana', name: 'Ana Prado', role: 'admin' },
    ],
  },
];

const hit: ChatMessage = {
  id: 'm1',
  conversationId: 'c1',
  authorId: 'ana',
  text: 'o relatório do financeiro está pronto',
  createdAt: '2026-08-10T10:00:00Z',
};

async function render(search: unknown = null, inputs?: Record<string, unknown>) {
  TestBed.resetTestingModule();
  const engine = createChat({ currentUserId: 'me', conversations });
  await TestBed.configureTestingModule({ imports: [MosChatSearch] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatSearch);
  fixture.componentRef.setInput('engine', engine);
  fixture.componentRef.setInput('search', search);
  for (const [key, value] of Object.entries(inputs ?? {})) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const type = async (value: string) => {
    const box = el.querySelector<HTMLInputElement>('input')!;
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 320)); // debounce 250ms
    fixture.detectChanges();
  };
  return { fixture, el, type, engine };
}

describe('MosChatSearch', () => {
  /*
   * Sem a capability do host, a busca continua existindo: ela varre o que a
   * lib já tem na memória; o servidor só acrescenta o histórico antigo.
   */
  it('sem a capability do host, ainda há busca — sobre o que está na memória', async () => {
    const { el, type, engine } = await render(null);
    expect(el.querySelector('input')).toBeTruthy();

    engine.execute({ type: 'ingest', conversationId: 'c1', messages: [hit] });
    await type('relatório');

    expect(el.querySelector('.mch-search-hit')?.textContent).toContain('relatório');
  });

  it('busca com debounce e lista os resultados com conversa e autor', async () => {
    const search = vi.fn(async () => [hit]);
    const { el, type } = await render(search);

    await type('relatório');
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledWith('relatório', undefined);
    const result = el.querySelector('.mch-search-hit')!;
    expect(result.textContent).toContain('Financeiro');
    expect(result.textContent).toContain('Ana Prado');
    expect(result.textContent).toContain('o relatório do financeiro');
  });

  it('abaixo do mínimo não consulta o servidor', async () => {
    const search = vi.fn(async () => [hit]);
    const { type } = await render(search);
    await type('a');
    expect(search).not.toHaveBeenCalled();
  });

  it('escopo por conversa repassa o conversationId', async () => {
    const search = vi.fn(async () => []);
    const { type } = await render(search, { conversationId: 'c1' });
    await type('nota');
    expect(search).toHaveBeenCalledWith('nota', { conversationId: 'c1' });
  });

  it('sem resultados avisa; clicar num resultado emite (found)', async () => {
    const empty = vi.fn(async () => []);
    const { el: emptyEl, type: typeEmpty } = await render(empty);
    await typeEmpty('inexistente');
    expect(emptyEl.textContent).toContain('Nenhuma mensagem encontrada.');

    const search = vi.fn(async () => [hit]);
    const { fixture, el, type } = await render(search);
    const found = vi.fn();
    fixture.componentInstance.found.subscribe(found);
    await type('relatório');
    el.querySelector<HTMLButtonElement>('.mch-search-hit')!.click();
    expect(found).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
  });

  it('falha do servidor não quebra a UI (lista vazia)', async () => {
    const search = vi.fn(async () => {
      throw new Error('HTTP 500');
    });
    const { el, type } = await render(search);
    await type('qualquer');
    expect(el.querySelector('.mch-search-hit')).toBeNull();
    expect(el.textContent).toContain('Nenhuma mensagem encontrada.');
  });
});

/*
 * BUSCA LOCAL — o que a lib já tem, achado na hora e sem depender de
 * servidor nenhum.
 */
describe('MosChatSearch — busca local', () => {
  const historico: ChatMessage[] = [
    {
      id: 'a1',
      conversationId: 'c1',
      authorId: 'ana',
      text: 'a Proposta do galpão travou no desconto',
      createdAt: '2026-08-10T09:00:00Z',
    },
    {
      id: 'a2',
      conversationId: 'c1',
      authorId: 'me',
      text: 'mandei a dúvida para o jurídico',
      createdAt: '2026-08-10T09:05:00Z',
    },
  ];

  const comHistorico = async (search: unknown = null) => {
    const r = await render(search);
    r.engine.execute({ type: 'ingest', conversationId: 'c1', messages: historico });
    r.fixture.detectChanges();
    return r;
  };

  const textos = (el: HTMLElement) =>
    [...el.querySelectorAll('.mch-search-hit-text')].map((n) => n.textContent!.trim());

  it('acha por parte da palavra, sem caixa e sem acento', async () => {
    const { el, type } = await comHistorico();

    await type('PRO');
    expect(textos(el).join(' ')).toContain('Proposta');

    await type('duvida'); // escrito sem acento; a mensagem tem
    expect(textos(el).join(' ')).toContain('dúvida');
  });

  it('destaca na tela o trecho que casou', async () => {
    const { el, type } = await comHistorico();
    await type('galpao');
    expect(el.querySelector('mark')?.textContent).toBe('galpão');
  });

  /* Servidor fora do ar não pode apagar o que já achamos aqui. */
  it('falha do servidor não derruba o resultado local', async () => {
    const quebrado = vi.fn(async () => {
      throw new Error('sem rede');
    });
    const { el, type } = await comHistorico(quebrado);

    await type('proposta');
    expect(quebrado).toHaveBeenCalled();
    expect(textos(el).join(' ')).toContain('Proposta');
  });

  it('resultado do servidor entra DEPOIS do local, sem repetir id', async () => {
    const antiga: ChatMessage = {
      id: 'velha',
      conversationId: 'c1',
      authorId: 'ana',
      text: 'proposta antiga, fora da memória',
      createdAt: '2026-01-02T09:00:00Z',
    };
    // o servidor devolve a antiga E uma que já temos: a repetida some
    const search = vi.fn(async () => [antiga, historico[0]]);
    const { el, type } = await comHistorico(search);

    await type('proposta');
    const lista = textos(el);
    expect(lista).toHaveLength(2);
    expect(lista[0]).toContain('galpão'); // local primeiro
    expect(lista[1]).toContain('fora da memória');
  });

  it('autoFocus põe o cursor no campo (quem abre por botão não clica de novo)', async () => {
    const { fixture, el } = await render(null, { autoFocus: true });
    await fixture.whenStable();
    expect(document.activeElement).toBe(el.querySelector('input'));
  });
});

/* Leitura do resultado na tela. */
describe('MosChatSearch — leitura do resultado', () => {
  it('mantém o espaço depois do nome do autor', async () => {
    const search = vi.fn(async () => [hit]);
    const { el, type } = await render(search);
    await type('relatório');
    // sem o espaço saía "Ana Prado:o relatório" (colado)
    expect(el.querySelector('.mch-search-hit-text')!.textContent).toContain(
      'Ana Prado: o relatório',
    );
  });

  it('escopado numa conversa, não repete o nome dela em cada resultado', async () => {
    const search = vi.fn(async () => [hit]);
    const { el, type } = await render(search, { conversationId: 'c1' });
    await type('relatório');
    expect(el.querySelector('.mch-search-hit')).toBeTruthy();
    expect(el.querySelector('.mch-search-hit-where')).toBeNull();

    const global = await render(search);
    await global.type('relatório');
    expect(global.el.querySelector('.mch-search-hit-where')?.textContent).toContain('Financeiro');
  });
});
