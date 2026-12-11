import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { Conversation, createChat } from '@mosaicoo/chat/core';

import { MosChatConversationList } from './mos-chat-conversation-list';

const dm: Conversation = {
  id: 'dm1',
  kind: 'dm',
  participants: [
    { id: 'me', name: 'Eu' },
    { id: 'ana', name: 'Ana Prado', presence: 'online' },
  ],
  unreadCount: 3,
  lastMessage: {
    id: 'x',
    conversationId: 'dm1',
    authorId: 'ana',
    text: 'até amanhã!',
    createdAt: '2026-08-09T18:00:00Z',
  },
};

const channel: Conversation = {
  id: 'c1',
  kind: 'channel',
  title: 'Financeiro',
  participants: [{ id: 'me', name: 'Eu', role: 'member' }],
};

async function render(conversations: Conversation[]) {
  const engine = createChat({ currentUserId: 'me', conversations });
  await TestBed.configureTestingModule({
    imports: [MosChatConversationList],
  }).compileComponents();
  const fixture = TestBed.createComponent(MosChatConversationList);
  fixture.componentRef.setInput('engine', engine);
  fixture.detectChanges();
  return { fixture, engine, el: fixture.nativeElement as HTMLElement };
}

describe('MosChatConversationList', () => {
  it('DM sem título herda o nome do outro participante, com presença e badge', async () => {
    const { el } = await render([dm, channel]);
    const items = el.querySelectorAll('.mch-item');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Ana Prado'); // dm primeiro (atividade)
    expect(items[0].textContent).toContain('até amanhã!');
    expect(items[0].querySelector('.mch-badge')?.textContent?.trim()).toBe('3');
    expect(items[0].querySelector('.mch-presence.mch-online')).toBeTruthy();
    expect(items[1].textContent).toContain('Financeiro');
  });

  it('clique emite a conversa e activeId realça o item', async () => {
    const { fixture, el } = await render([dm, channel]);
    const selected = vi.fn();
    fixture.componentInstance.select.subscribe(selected);
    fixture.componentRef.setInput('activeId', 'c1');
    fixture.detectChanges();

    (el.querySelectorAll('.mch-item')[0] as HTMLButtonElement).click();
    expect(selected).toHaveBeenCalledWith(expect.objectContaining({ id: 'dm1' }));
    expect(el.querySelectorAll('.mch-item')[1].classList).toContain('mch-active');
  });

  it('reflete o motor ao vivo: mensagem remota reordena e marca não-lida', async () => {
    const { fixture, engine, el } = await render([dm, channel]);
    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message',
        message: {
          id: 'n1',
          conversationId: 'c1',
          authorId: 'ana',
          text: 'reunião já!',
          createdAt: '2026-08-09T19:00:00Z',
        },
      },
    });
    fixture.detectChanges();
    const items = el.querySelectorAll('.mch-item');
    expect(items[0].textContent).toContain('Financeiro'); // promovida
    expect(items[0].querySelector('.mch-badge')?.textContent?.trim()).toBe('1');
  });

  it('estado vazio', async () => {
    const { el } = await render([]);
    expect(el.textContent).toContain('Nenhuma conversa ainda.');
  });

  it('fixada vem primeiro (ordenação do motor) e exibe o indicador', async () => {
    const { fixture, engine, el } = await render([dm, channel]);
    engine.execute({ type: 'pinConversation', conversationId: 'c1', pinned: true });
    fixture.detectChanges();
    const items = el.querySelectorAll('.mch-item');
    expect(items[0].textContent).toContain('Financeiro'); // fixada passou o DM ativo
    expect(items[0].querySelector('.mch-item-pin')).toBeTruthy();
    expect(items[1].querySelector('.mch-item-pin')).toBeNull();
  });

  it('busca no topo filtra conversas por título na hora (local)', async () => {
    const { fixture, el } = await render([dm, channel]);
    const box = el.querySelector<HTMLInputElement>('.mch-list-search input')!;
    box.value = 'finan';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const items = el.querySelectorAll('.mch-item');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('Financeiro');
    expect(el.textContent).toContain('Conversas'); // rótulo da seção

    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(2); // lista de volta
  });

  /* O filtro da lista usa o MESMO casamento da busca de mensagens: partes
     de palavra, sem caixa, sem acento e vários termos em qualquer ordem. */
  it('filtro por título ignora acento e caixa e aceita vários termos', async () => {
    const galpao: Conversation = {
      id: 'c2',
      kind: 'channel',
      title: 'Proposta Galpão Cajamar',
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
    };
    const { fixture, el } = await render([dm, channel, galpao]);
    const box = el.querySelector<HTMLInputElement>('.mch-list-search input')!;
    const filtrar = (valor: string) => {
      box.value = valor;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
      return [...el.querySelectorAll('.mch-item')].map((i) => i.textContent ?? '');
    };

    expect(filtrar('GALPAO')).toEqual([expect.stringContaining('Galpão')]);
    expect(filtrar('cajamar proposta')).toEqual([expect.stringContaining('Galpão')]);
    expect(filtrar('ana')).toEqual([expect.stringContaining('Ana Prado')]);
  });

  it('com a capability, a seção Mensagens traz o histórico; clicar emite messageSelect', async () => {
    const { fixture, el } = await render([dm, channel]);
    const hit = {
      id: 'm9',
      conversationId: 'c1',
      authorId: 'me',
      text: 'ata da reunião anexada',
      createdAt: '2026-08-10T09:00:00Z',
    };
    const search = vi.fn(async () => [hit]);
    fixture.componentRef.setInput('search', search);
    fixture.detectChanges();

    const box = el.querySelector<HTMLInputElement>('.mch-list-search input')!;
    box.value = 'reunião';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 320)); // debounce
    fixture.detectChanges();

    expect(search).toHaveBeenCalledWith('reunião');
    expect(el.textContent).toContain('Mensagens');
    const rows = [...el.querySelectorAll('.mch-item')];
    const messageRow = rows.find((r) => r.textContent?.includes('ata da reunião'))!;
    expect(messageRow.textContent).toContain('Financeiro'); // conversa resolvida

    const picked = vi.fn();
    fixture.componentInstance.messageSelect.subscribe(picked);
    (messageRow as HTMLButtonElement).click();
    expect(picked).toHaveBeenCalledWith(expect.objectContaining({ id: 'm9' }));
  });

  it('sem capability não há seção Mensagens; sem resultado nenhum, avisa', async () => {
    const { fixture, el } = await render([dm, channel]);
    const box = el.querySelector<HTMLInputElement>('.mch-list-search input')!;
    box.value = 'inexistente-xyz';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    expect(el.textContent).not.toContain('Mensagens');
    expect(el.textContent).toContain('Nenhuma conversa ou mensagem encontrada.');
    expect(el.textContent).not.toContain('Nenhuma conversa ainda.');
  });

  it('searchable=false remove a caixa de busca', async () => {
    const { fixture, el } = await render([dm]);
    fixture.componentRef.setInput('searchable', false);
    fixture.detectChanges();
    expect(el.querySelector('.mch-list-search')).toBeNull();
  });

  it('arquivadas ficam ocultas por padrão; showArchived exibe esmaecidas', async () => {
    const { fixture, el } = await render([dm, { ...channel, archived: true }]);
    expect(el.querySelectorAll('.mch-item')).toHaveLength(1);

    fixture.componentRef.setInput('showArchived', true);
    fixture.detectChanges();
    const items = el.querySelectorAll('.mch-item');
    expect(items).toHaveLength(2);
    expect(items[1].classList).toContain('mch-archived');
  });
  // -- paleta de tipos ---------------------------------------------------------

  const railTitles = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLButtonElement>('.mch-rail-btn')].map((b) => b.title.split(' · ')[0]);

  it('a paleta some quando só existe UM tipo (filtrar por ele é ruído)', async () => {
    const { el } = await render([dm]);
    expect(el.querySelector('.mch-rail')).toBeNull();
  });

  it('a paleta mostra só os tipos que EXISTEM, na ordem canônica', async () => {
    const { el } = await render([
      dm,
      channel,
      { ...channel, id: 'c2', broadcast: true, title: 'Avisos' },
      { id: 'ai1', kind: 'ai', title: 'Assistente', participants: [{ id: 'me', name: 'Eu' }] },
    ]);
    // sem 'Atendimento' nem 'Vinculadas': não há conversa desses tipos
    expect(railTitles(el)).toEqual(['Tudo', 'Diretas', 'Grupos', 'Avisos', 'Assistente']);
  });

  it('escolher um tipo filtra a lista; "Tudo" volta a mostrar todas', async () => {
    const { el, fixture } = await render([dm, channel]);
    const grupos = [...el.querySelectorAll<HTMLButtonElement>('.mch-rail-btn')].find((b) =>
      b.title.startsWith('Grupos'),
    )!;
    grupos.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(1);
    expect(el.textContent).toContain('Financeiro');

    el.querySelector<HTMLButtonElement>('.mch-rail-btn')!.click(); // Tudo
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(2);
  });

  /* O ponto informa "tem coisa nova aqui dentro" — em "Tudo" ele acenderia
     sempre que qualquer outro acendesse, o que não informa nada. */
  it('ponto verde só no tipo com não-lida, nunca em "Tudo"', async () => {
    const { el } = await render([dm, channel]);
    const comPonto = [...el.querySelectorAll<HTMLButtonElement>('.mch-rail-btn')].filter((b) =>
      b.querySelector('.mch-rail-dot'),
    );
    expect(comPonto).toHaveLength(1);
    expect(comPonto[0].title).toContain('Diretas');
    expect(comPonto[0].title).toContain('3 não lidas'); // o rótulo acessível diz quantas
  });

  /* Sem isto a lista ficaria vazia com o botão já fora da paleta: sem saída.
     Arquivo o canal de AVISOS (sou dono dele) — o core recusaria arquivar
     uma DM, que não tem gestão. */
  it('tipo escolhido que deixa de existir cai em "Tudo"', async () => {
    const avisos: Conversation = {
      id: 'c9',
      kind: 'channel',
      title: 'Avisos',
      broadcast: true,
      participants: [{ id: 'me', name: 'Eu', role: 'owner' }],
    };
    const { el, fixture, engine } = await render([dm, channel, avisos]);
    [...el.querySelectorAll<HTMLButtonElement>('.mch-rail-btn')]
      .find((b) => b.title.startsWith('Avisos'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(1);

    const result = engine.execute({
      type: 'archiveConversation',
      conversationId: 'c9',
      archived: true,
    });
    expect(result.ok).toBe(true); // se falhar, o teste não prova nada
    fixture.detectChanges();

    expect(railTitles(el)).toEqual(['Tudo', 'Diretas', 'Grupos']); // Avisos saiu
    expect(el.querySelectorAll('.mch-item')).toHaveLength(2); // caiu em Tudo, não vazio
  });

  it('buscar ignora o tipo escolhido (quem busca quer achar)', async () => {
    const { el, fixture } = await render([dm, channel]);
    [...el.querySelectorAll<HTMLButtonElement>('.mch-rail-btn')]
      .find((b) => b.title.startsWith('Grupos'))!
      .click();
    fixture.detectChanges();

    const box = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    box.value = 'Ana';
    box.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.textContent).toContain('Ana Prado');
  });

  it('o host pode desligar a paleta', async () => {
    const { el, fixture } = await render([dm, channel]);
    fixture.componentRef.setInput('kindRail', false);
    fixture.detectChanges();
    expect(el.querySelector('.mch-rail')).toBeNull();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(2);
  });
  /* O ponto é ALERTA: quem silenciou pediu para não ser chamado. A
     conversa continua no balde e a contagem continua na linha — só o
     chamado some. */
  it('silenciada não acende o ponto da paleta, mas continua contando', async () => {
    const { el, fixture, engine } = await render([dm, channel]);
    expect(el.querySelector('.mch-rail-dot')).toBeTruthy();

    engine.execute({ type: 'muteConversation', conversationId: 'dm1', muted: true });
    fixture.detectChanges();

    expect(el.querySelector('.mch-rail-dot')).toBeNull();
    expect(el.querySelector('.mch-badge')?.textContent).toContain('3'); // o fato fica
    expect(railTitles(el)).toContain('Diretas'); // e o tipo não some do filtro
  });
});
