import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ChatParticipant, Conversation, createChat } from '@mosaicoo/chat/core';

import { WorkspaceLayout } from '../workspace/mos-chat-workspace';
import { ChatScreenFeatures, ChatUserDirectoryFn, MosChatScreen } from './mos-chat-screen';

const conversations: Conversation[] = [
  {
    id: 'c1',
    kind: 'channel',
    title: 'Financeiro',
    participants: [{ id: 'me', name: 'Eu', role: 'owner' }],
  },
  {
    id: 'c2',
    kind: 'channel',
    title: 'Operação',
    participants: [{ id: 'me', name: 'Eu', role: 'owner' }],
  },
];

const PEOPLE: ChatParticipant[] = [
  { id: 'ana', name: 'Ana Prado' },
  { id: 'bruno', name: 'Bruno Lima' },
  { id: 'me', name: 'Eu' },
];

const directory: ChatUserDirectoryFn = async (query) =>
  PEOPLE.filter((p) => p.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));

async function render(
  options: {
    listUsers?: ChatUserDirectoryFn | null;
    features?: ChatScreenFeatures;
    layout?: WorkspaceLayout;
  } = {},
) {
  const engine = createChat({ currentUserId: 'me', conversations });
  await TestBed.configureTestingModule({ imports: [MosChatScreen] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatScreen);
  fixture.componentRef.setInput('engine', engine);
  if (options.listUsers !== undefined) fixture.componentRef.setInput('listUsers', options.listUsers);
  if (options.features) fixture.componentRef.setInput('features', options.features);
  if (options.layout) fixture.componentRef.setInput('layout', options.layout);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { fixture, engine, el, settle };
}

const buttons = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>('.mch-bar button')].map((b) => b.textContent!.trim());

/** O modo virou SEGMENTED: dois botões de ícone, não um botão de texto
 * que exibia o estado atual. Alcançados pelo rótulo acessível. */
const modo = (el: HTMLElement, qual: 'única' | 'várias') =>
  el.querySelector<HTMLButtonElement>(
    `.mch-seg button[aria-label="${qual === 'única' ? 'Uma conversa' : 'Várias conversas'}"]`,
  )!;

/**
 * O padrão da tela é UMA conversa. Os testes de multi-conversa ligam o modo
 * — se o padrão voltar a ser o multi, é este `ligarMulti` que fica sem
 * efeito e nada quebra, então o padrão tem teste próprio ("a tela abre em
 * UMA conversa").
 */
const ligarMulti = async (el: HTMLElement, settle: () => Promise<void>) => {
  modo(el, 'várias').click();
  await settle();
};

const click = (el: HTMLElement, text: string) => {
  const found = [...el.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent!.trim() === text,
  );
  if (!found) throw new Error(`botão "${text}" não encontrado`);
  found.click();
};

describe('MosChatScreen', () => {
  it('sem diretório de usuários, criar conversa/grupo NÃO aparece', async () => {
    const { el } = await render({ listUsers: null });
    expect(buttons(el).join(' ')).not.toContain('Nova conversa');
    expect(buttons(el).join(' ')).not.toContain('Novo grupo');
  });

  it('com diretório, as ações de criação aparecem', async () => {
    const { el } = await render({ listUsers: directory });
    const bar = buttons(el).join(' ');
    expect(bar).toContain('Nova conversa');
    expect(bar).toContain('Novo grupo');
  });

  it('features desliga ação mesmo tendo diretório', async () => {
    const { el } = await render({ listUsers: directory, features: { groups: false } });
    const bar = buttons(el).join(' ');
    expect(bar).toContain('Nova conversa');
    expect(bar).not.toContain('Novo grupo');
  });

  it('features desliga o filtro de arquivadas e o toggle de workspace', async () => {
    const { el } = await render({
      listUsers: directory,
      features: { archive: false, workspace: false },
    });
    expect(el.querySelector('.mch-chip')).toBeNull(); // filtro de arquivadas
    expect(el.querySelector('.mch-seg')).toBeNull(); // modo de exibição
  });

  /*
   * Esconder o botão não basta: se o host desliga o workspace, abrir a
   * segunda conversa tem de TROCAR o painel. Senão desligamos a interface
   * e deixamos o comportamento ligado.
   */
  it('features.workspace desligado força o modo uma conversa', async () => {
    const { el, settle } = await render({ features: { workspace: false } });
    const items = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    items[0].click();
    await settle();
    items[1].click();
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0); // sem grade
    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
  });

  it('o seletor não oferece o próprio usuário', async () => {
    const { el, settle } = await render({ listUsers: directory });
    click(el, 'Nova conversa');
    await settle();
    const names = [...el.querySelectorAll('.mch-pick-person')].map((p) => p.textContent!.trim());
    expect(names).toEqual(['Ana Prado', 'Bruno Lima']);
  });

  it('escolher pessoa cria a DM e abre no workspace', async () => {
    const { el, engine, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    click(el, 'Nova conversa');
    await settle();
    click(el, 'Ana Prado');
    await settle();

    const created = engine.state.conversations.find((c) => c.kind === 'dm');
    expect(created?.participants.map((p) => p.id).sort()).toEqual(['ana', 'me']);
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(1);
  });

  /*
   * NÃO basta afirmar "não duplicou": o core já recusa id repetido
   * (`duplicate-id`), então essa asserção passaria mesmo sem o nosso
   * código (verificado por mutação). O que só o nosso código garante é
   * REABRIR — por isso o painel é fechado antes de escolher de novo.
   */
  it('a mesma pessoa REABRE a DM existente em vez de falhar calada', async () => {
    const { el, engine, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    click(el, 'Nova conversa');
    await settle();
    click(el, 'Ana Prado');
    await settle();
    const dms = engine.state.conversations.filter((c) => c.kind === 'dm').length;

    // botão do painel é só ícone (título, sem texto)
    el.querySelector<HTMLButtonElement>('.mch-pane-tools button[title="Fechar"]')!.click();
    await settle();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0);

    click(el, 'Nova conversa');
    await settle();
    click(el, 'Ana Prado');
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(1);
    expect(engine.state.conversations.filter((c) => c.kind === 'dm')).toHaveLength(dms);
  });

  it('grupo acumula participantes e só cria ao confirmar', async () => {
    const { el, engine, settle } = await render({ listUsers: directory });
    click(el, 'Novo grupo');
    await settle();
    click(el, 'Ana Prado');
    await settle();
    click(el, 'Bruno Lima');
    await settle();

    expect(engine.state.conversations.some((c) => c.id.startsWith('grp-'))).toBe(false);

    const name = el.querySelector<HTMLInputElement>('.mch-field')!;
    name.value = 'Financeiro 2';
    name.dispatchEvent(new Event('input'));
    click(el, 'Criar');
    await settle();

    const group = engine.state.conversations.find((c) => c.title === 'Financeiro 2');
    expect(group?.participants.map((p) => p.id).sort()).toEqual(['ana', 'bruno', 'me']);
    // o criador vira owner (regra do core) — sem isso não há ⋮ de gestão
    expect(group?.participants.find((p) => p.id === 'me')?.role).toBe('owner');
  });

  /*
   * Sem este filtro o seletor ofereceria gente que já está na conversa — o
   * core recusa e o clique não faria nada.
   */
  it('adicionar participante NÃO oferece quem já está na conversa', async () => {
    const { el, engine, settle } = await render({ listUsers: directory });
    engine.execute({
      type: 'createConversation',
      conversation: {
        id: 'g1',
        kind: 'channel',
        title: 'Com a Ana',
        participants: [
          { id: 'me', name: 'Eu' },
          { id: 'ana', name: 'Ana Prado', role: 'member' },
        ],
      },
    });
    await settle();
    [...el.querySelectorAll<HTMLElement>('.mch-item')]
      .find((i) => i.textContent?.includes('Com a Ana'))!
      .click();
    await settle();

    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    await settle();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Participantes'))!
      .click();
    await settle();
    el.querySelector<HTMLButtonElement>('.mch-person-add')!.click();
    await settle();

    const oferecidos = [...el.querySelectorAll('.mch-pick-person')].map((p) =>
      p.textContent!.trim(),
    );
    expect(oferecidos).toEqual(['Bruno Lima']); // Ana já está; eu também
  });

  /*
   * Uma conversa é o PAINEL puro — nada de workspace com um painel só.
   * Não há o que organizar quando não há com quem dividir espaço, então a
   * barra de grade (mover, fechar, redimensionar) não deve existir.
   */
  /*
   * O PADRÃO é uma conversa: quem chega para responder uma mensagem não deve
   * receber uma grade para desfazer.
   */
  it('a tela abre em UMA conversa, com o segmented marcando o modo', async () => {
    const { el, settle } = await render({ listUsers: directory });
    expect(modo(el, 'única').getAttribute('aria-pressed')).toBe('true');
    expect(modo(el, 'várias').getAttribute('aria-pressed')).toBe('false');

    const itens = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    itens[0].click();
    await settle();
    itens[1].click();
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0); // sem grade
    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
  });

  it('modo UMA conversa mostra o painel puro, sem barra de grade', async () => {
    const { el, settle } = await render({ listUsers: directory });
    modo(el, 'única').click();
    await settle();

    const items = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    items[0].click();
    await settle();
    items[1].click();
    await settle();

    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
    expect(el.querySelector('.mch-pane')).toBeNull();
    expect(el.querySelector('.mch-pane-bar')).toBeNull();
  });

  /*
   * O layout NÃO é tocado no modo único. Se fosse, religar o multi
   * abriria de uma vez tudo o que o usuário só espiou — e perderia os
   * painéis que ele tinha arrumado antes.
   */
  it('alternar para única e voltar RESTAURA os painéis como estavam', async () => {
    const { el, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    const items = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    items[0].click();
    await settle();
    items[1].click();
    await settle();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);

    modo(el, 'única').click();
    await settle();
    [...el.querySelectorAll<HTMLElement>('.mch-item')][0].click(); // espia a outra
    await settle();

    modo(el, 'várias').click();
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);
  });

  it('modo VÁRIAS conversas abre lado a lado sem repetir', async () => {
    const { el, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    const items = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    items[0].click();
    await settle();
    items[1].click();
    await settle();
    items[0].click(); // já aberta: não duplica
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);
  });

  it('painel FECHADO no multi não reaparece ao trocar para uma conversa', async () => {
    const { el, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    [...el.querySelectorAll<HTMLElement>('.mch-item')][0].click();
    await settle();
    el.querySelector<HTMLButtonElement>('.mch-pane-tools button[title="Fechar"]')!.click();
    await settle();

    modo(el, 'única').click();
    await settle();

    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(0);
  });

  it('layout do host é respeitado e a mudança sai por layoutChange', async () => {
    const { el, fixture, settle } = await render({
      listUsers: directory,
      layout: { panes: [{ conversationId: 'c1', size: 'M' }] },
    });
    await ligarMulti(el, settle);
    const emitted: WorkspaceLayout[] = [];
    fixture.componentInstance.layoutChange.subscribe((l: WorkspaceLayout) => emitted.push(l));

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(1);

    [...el.querySelectorAll<HTMLElement>('.mch-item')][1].click();
    await settle();

    expect(emitted.at(-1)!.panes.map((p) => p.conversationId)).toEqual(['c1', 'c2']);
  });

  it('resposta lenta de busca antiga não sobrescreve a nova', async () => {
    const slow: ChatUserDirectoryFn = (query) =>
      new Promise((resolve) =>
        setTimeout(
          () => resolve(PEOPLE.filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))),
          query === 'a' ? 30 : 0,
        ),
      );
    const { el, settle } = await render({ listUsers: slow });
    click(el, 'Nova conversa');
    await settle();

    const field = el.querySelectorAll<HTMLInputElement>('.mch-field')[0];
    field.value = 'a';
    field.dispatchEvent(new Event('input'));
    field.value = 'bruno';
    field.dispatchEvent(new Event('input'));

    await new Promise((r) => setTimeout(r, 60));
    await settle();

    const names = [...el.querySelectorAll('.mch-pick-person')].map((p) => p.textContent!.trim());
    expect(names).toEqual(['Bruno Lima']);
  });

  it('falha na busca de pessoas vira aviso, não lista vazia silenciosa', async () => {
    const broken: ChatUserDirectoryFn = async () => {
      throw new Error('sem rede');
    };
    const { el, settle } = await render({ listUsers: broken });
    click(el, 'Nova conversa');
    await settle();

    expect(el.querySelector('.mch-error')?.textContent).toContain('Não foi possível buscar');
  });
  /*
   * Sem a moldura, um host que não pinte nada atrás fica com a lista na
   * mesma cor do resto — foi o que obrigou um consumidor a ter CSS próprio.
   */
  it('moldura: a tela pinta a superfície e a lista vira cartão', async () => {
    const { el, fixture } = await render({ listUsers: directory });
    expect((el as HTMLElement).classList).toContain('mch-framed');

    fixture.componentRef.setInput('features', { frame: false });
    fixture.detectChanges();
    expect((el as HTMLElement).classList).not.toContain('mch-framed');
  });

  /* A barra usa os átomos do DS: tonal para a ação principal, chip de
     filtro para arquivadas, segmented para o modo. */
  it('barra segue os átomos do DS (tonal, chip e segmented)', async () => {
    const { el } = await render({ listUsers: directory });
    expect(el.querySelector('.mch-btn-tonal')?.textContent).toContain('Nova conversa');
    expect(el.querySelector('.mch-btn-outline')?.textContent).toContain('Novo grupo');
    expect(el.querySelector('.mch-chip')?.textContent).toContain('Arquivadas');
    expect(el.querySelectorAll('.mch-seg button')).toHaveLength(2);

    // todo controle da barra tem ícone: nada de texto solto
    expect(el.querySelectorAll('.mch-bar mch-icon').length).toBeGreaterThanOrEqual(5);
  });

  it('o chip de arquivadas marca o próprio estado (aria-pressed)', async () => {
    const { el, fixture } = await render({ listUsers: directory });
    const chip = el.querySelector<HTMLButtonElement>('.mch-chip')!;
    expect(chip.getAttribute('aria-pressed')).toBe('false');

    chip.click();
    fixture.detectChanges();
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.classList).toContain('mch-on');
  });
  // -- foco da conversa escolhida ---------------------------------------------

  /*
   * O realce segue a conversa ESCOLHIDA, não o último painel aberto: clicar
   * numa conversa já aberta move o destaque para ela.
   */
  it('clicar numa conversa JÁ aberta move o destaque para ela', async () => {
    const { el, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    const itens = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    itens[0].click(); // Financeiro
    await settle();
    itens[1].click(); // Operação — vira o último painel
    await settle();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);
    expect(el.querySelector('.mch-item.mch-active')?.textContent).toContain('Operação');

    itens[0].click(); // volta para a PRIMEIRA, que já está aberta
    await settle();

    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2); // nada abriu de novo
    expect(el.querySelector('.mch-item.mch-active')?.textContent).toContain('Financeiro');
    expect(el.querySelector('.mch-pane-active .mch-pane-title')?.textContent).toContain(
      'Financeiro',
    );
  });

  it('o painel em foco é UM só, e acompanha a escolha', async () => {
    const { el, settle } = await render({ listUsers: directory });
    await ligarMulti(el, settle);
    [...el.querySelectorAll<HTMLElement>('.mch-item')].forEach((i) => i.click());
    await settle();
    expect(el.querySelectorAll('.mch-pane-active')).toHaveLength(1);
  });
  // -- celular -----------------------------------------------------------------

  /**
   * jsdom não tem `matchMedia`. Aqui ele é dublado para valer o que o
   * teste quiser — é o mesmo caminho que o componente usa em produção,
   * então o comportamento testado é o real, não um atalho.
   */
  function comTelaEstreita(estreita: boolean): void {
    vi.stubGlobal('matchMedia', (consulta: string) => ({
      matches: estreita,
      media: consulta,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  it('celular: multi-conversa é DESLIGADO, não só escondido', async () => {
    comTelaEstreita(true);
    const { el, settle } = await render({ listUsers: directory });
    expect((el as HTMLElement).classList).toContain('mch-compact');
    expect(el.querySelector('.mch-seg')).toBeNull(); // sem alternância

    const itens = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    itens[0].click();
    await settle();
    itens[1].click();
    await settle();

    // abrir a segunda TROCA: nada de painéis lado a lado num celular
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0);
    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
    vi.unstubAllGlobals();
  });

  /* Lista e conversa não cabem juntas: é uma OU outra, com caminho de
     volta — senão o único jeito de voltar seria o botão do navegador, que
     sai da tela do chat inteira. */
  it('celular: a lista dá lugar à conversa, e o voltar traz de volta', async () => {
    comTelaEstreita(true);
    const { el, settle } = await render({ listUsers: directory });
    expect((el as HTMLElement).classList).not.toContain('mch-has-active');
    expect(el.querySelector('.mch-back')).toBeNull();

    [...el.querySelectorAll<HTMLElement>('.mch-item')][0].click();
    await settle();
    expect((el as HTMLElement).classList).toContain('mch-has-active');

    const voltar = el.querySelector<HTMLButtonElement>('.mch-back')!;
    expect(voltar.textContent).toContain('Conversas');
    voltar.click();
    await settle();

    expect((el as HTMLElement).classList).not.toContain('mch-has-active');
    expect(el.querySelector('.mch-back')).toBeNull();
    vi.unstubAllGlobals();
  });

  it('tela larga segue com os dois lados e a alternância de modo', async () => {
    comTelaEstreita(false);
    const { el, settle } = await render({ listUsers: directory });
    expect((el as HTMLElement).classList).not.toContain('mch-compact');
    expect(el.querySelector('.mch-seg')).toBeTruthy();
    await ligarMulti(el, settle);

    const itens = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    itens[0].click();
    await settle();
    itens[1].click();
    await settle();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2); // lado a lado
    expect(el.querySelector('.mch-back')).toBeNull();
    vi.unstubAllGlobals();
  });
});
