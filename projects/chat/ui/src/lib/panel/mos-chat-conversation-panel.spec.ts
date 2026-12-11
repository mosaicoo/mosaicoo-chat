import { describe, expect, it, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';

import { ChatMessage, Conversation, createChat } from '@mosaicoo/chat/core';

import { MosChatComposer } from '../composer/mos-chat-composer';
import { MosChatConversationPanel } from './mos-chat-conversation-panel';

const group: Conversation = {
  id: 'c1',
  kind: 'channel',
  title: 'Grupo Financeiro',
  participants: [
    { id: 'me', name: 'Eu', role: 'member' },
    { id: 'ana', name: 'Ana', role: 'admin' },
  ],
  unreadCount: 2,
};

const seed: ChatMessage[] = [
  {
    id: 'm1',
    conversationId: 'c1',
    authorId: 'ana',
    text: 'relatório pronto?',
    createdAt: '2026-08-09T10:00:00Z',
  },
  {
    id: 'm2',
    conversationId: 'c1',
    authorId: 'me',
    text: 'quase',
    createdAt: '2026-08-09T10:01:00Z',
    status: 'sent',
  },
];

async function render(options?: {
  conversations?: Conversation[];
  messages?: ChatMessage[];
  conversationId?: string;
  readOnly?: boolean;
  inputs?: Record<string, unknown>;
}) {
  const engine = createChat({
    currentUserId: 'me',
    conversations: options?.conversations ?? [group],
    messages: options?.messages ?? seed,
    readOnly: options?.readOnly ?? false,
    now: () => '2026-08-09T12:00:00.000Z',
    newId: () => 'novo',
  });
  TestBed.resetTestingModule(); // permite múltiplos renders no mesmo `it`
  await TestBed.configureTestingModule({
    imports: [MosChatConversationPanel],
  }).compileComponents();
  const fixture = TestBed.createComponent(MosChatConversationPanel);
  fixture.componentRef.setInput('engine', engine);
  fixture.componentRef.setInput('conversationId', options?.conversationId ?? 'c1');
  for (const [chave, valor] of Object.entries(options?.inputs ?? {})) {
    fixture.componentRef.setInput(chave, valor);
  }
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, engine, el: fixture.nativeElement as HTMLElement };
}

const textarea = (el: HTMLElement) => el.querySelector<HTMLTextAreaElement>('textarea')!;
/**
 * As ações da mensagem ficam no menu da SETA, e só UM menu fica aberto por
 * vez: o helper percorre as mensagens até achar a ação ("a primeira
 * disponível"). Busca pelo TEXTO, que é o que o usuário lê no menu.
 */
const inOpenMenu = (el: HTMLElement, label: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('.mch-msg-menu button')].find(
    (b) => b.textContent!.trim() === label,
  );

function action(
  fixture: ComponentFixture<MosChatConversationPanel>,
  el: HTMLElement,
  label: string,
): HTMLButtonElement | undefined {
  const already = inOpenMenu(el, label);
  if (already) return already;
  for (const more of [...el.querySelectorAll<HTMLButtonElement>('.mch-msg-more')]) {
    more.click();
    fixture.detectChanges();
    const found = inOpenMenu(el, label);
    if (found) return found;
    more.click(); // fecha e tenta a próxima
    fixture.detectChanges();
  }
  return undefined;
}

/** Reagir é a linha de emojis no topo do menu, não um item. */
function quickReact(
  fixture: ComponentFixture<MosChatConversationPanel>,
  el: HTMLElement,
  emoji = '👍',
): HTMLButtonElement | undefined {
  for (const more of [...el.querySelectorAll<HTMLButtonElement>('.mch-msg-more')]) {
    more.click();
    fixture.detectChanges();
    const found = [...el.querySelectorAll<HTMLButtonElement>('.mch-quick-react button')].find(
      (b) => b.textContent!.trim() === emoji,
    );
    if (found) return found;
    more.click();
    fixture.detectChanges();
  }
  return undefined;
}

describe('MosChatConversationPanel', () => {
  it('renderiza cabeçalho, mensagens e consome as não-lidas ao abrir', async () => {
    const { el, engine } = await render();
    expect(el.querySelector('h2')?.textContent).toContain('Grupo Financeiro');
    expect(el.textContent).toContain('2 participantes');
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(2);
    expect(engine.query.conversation('c1')?.unreadCount).toBe(0); // markRead
  });

  it('composer envia pelo motor', async () => {
    const { el, fixture } = await render();
    textarea(el).value = 'enviando do painel';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    const bubbles = el.querySelectorAll('mos-chat-message');
    expect(bubbles[bubbles.length - 1].textContent).toContain('enviando do painel');
  });

  it('responder cita a mensagem: contexto no composer e replyToId no envio', async () => {
    const { el, fixture, engine } = await render();
    action(fixture, el, 'Responder')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-context')?.textContent).toContain('Respondendo Ana');

    textarea(el).value = 'sim, hoje sai';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    const sent = engine.query.messagesOf('c1').at(-1)!;
    expect(sent.replyToId).toBe('m1');
    expect(el.querySelector('.mch-quote')?.textContent).toContain('relatório pronto?');
    expect(el.querySelector('.mch-context')).toBeNull(); // contexto limpo
  });

  it('editar pré-carrega o texto e executa edit no motor', async () => {
    const { el, fixture, engine } = await render();
    action(fixture, el, 'Editar')!.click();
    fixture.detectChanges();
    expect(textarea(el).value).toBe('quase');

    textarea(el).value = 'quase — sai em 1h';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    const edited = engine.query.messagesOf('c1').find((m) => m.id === 'm2')!;
    expect(edited.text).toBe('quase — sai em 1h');
    expect(edited.editedAt).toBeDefined();
    expect(el.textContent).toContain('editada');
  });

  it('apagar e reagir agem no motor; ações somem na apagada', async () => {
    const { el, fixture } = await render();
    quickReact(fixture, el)!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-reaction')?.textContent).toContain('👍 1');

    // apagar é irreversível para os outros: o menu pede confirmação
    action(fixture, el, 'Apagar')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-confirm')?.textContent).toContain('Apagar esta mensagem?');
    expect(el.textContent).not.toContain('Mensagem apagada'); // ainda não

    inOpenMenu(el, 'Apagar')!.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Mensagem apagada');
    expect(action(fixture, el, 'Apagar')).toBeUndefined(); // só a minha tinha apagar
  });

  it('broadcast sem papel de admin: aviso no lugar do composer, mas REAGIR continua', async () => {
    const { el, fixture } = await render({
      conversations: [{ ...group, broadcast: true }],
    });
    expect(el.textContent).toContain('Somente administradores publicam neste canal.');
    expect(el.querySelector('mos-chat-composer')).toBeNull();
    // membro reage, mas não responde/edita
    expect(action(fixture, el, 'Responder')).toBeUndefined();
    expect(action(fixture, el, 'Editar')).toBeUndefined();
    quickReact(fixture, el)!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-reaction')?.textContent).toContain('👍 1');
  });

  it('conversa arquivada: chip no cabeçalho, aviso e nenhuma ação', async () => {
    const { el } = await render({
      conversations: [{ ...group, archived: true, unreadCount: 0 }],
    });
    expect(el.querySelector('.mch-chip')?.textContent).toContain('arquivada');
    expect(el.textContent).toContain('Conversa arquivada.');
    expect(el.querySelector('mos-chat-composer')).toBeNull();
    expect(el.querySelector('.mch-msg-more')).toBeNull();
  });

  it('sessão somente leitura: aviso e sem ações de mensagem', async () => {
    const { el } = await render({ readOnly: true });
    expect(el.textContent).toContain('Somente leitura.');
    expect(el.querySelector('mos-chat-composer')).toBeNull();
    expect(el.querySelector('.mch-msg-more')).toBeNull();
  });

  it('conversa inexistente e conversa vazia têm estados próprios', async () => {
    const { el } = await render({ conversationId: 'nada' });
    expect(el.textContent).toContain('Selecione uma conversa.');

    const empty = await render({ messages: [] });
    expect(empty.el.textContent).toContain('Sem mensagens — comece a conversa.');
  });

  it('typing remoto vira "está digitando…" no subtítulo (e não muda o estado)', async () => {
    const { el, fixture, engine } = await render();
    engine.execute({
      type: 'applyRemote',
      event: { type: 'typing', conversationId: 'c1', participantId: 'ana' },
    });
    fixture.detectChanges();
    expect(el.querySelector('.mch-header-text p')?.textContent).toContain('Ana está digitando…');
  });

  it('mensagem failed ganha ação Reenviar que a devolve a sending', async () => {
    const { el, fixture, engine } = await render({
      messages: [...seed, { ...seed[1], id: 'mf', text: 'não foi', status: 'failed' }],
    });
    expect(el.textContent).toContain('falhou');
    action(fixture, el, 'Reenviar')!.click();
    fixture.detectChanges();
    expect(engine.query.messagesOf('c1').find((m) => m.id === 'mf')?.status).toBe('sending');
    expect(action(fixture, el, 'Reenviar')).toBeUndefined(); // sumiu junto com o failed
  });

  it('composer digitando emite typing throttled com o id da conversa', async () => {
    const { el, fixture } = await render();
    const emitted: string[] = [];
    fixture.componentInstance.typing.subscribe((id: string) => emitted.push(id));
    const box = el.querySelector<HTMLTextAreaElement>('textarea')!;
    for (let i = 0; i < 3; i++) {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    }
    expect(emitted).toEqual(['c1']); // 3 teclas, 1 sinal (throttle 2,5s)
  });

  it('anexo: upload no pick, chip pendente, send leva os anexos e limpa', async () => {
    const { el, fixture, engine } = await render();
    const upload = vi.fn(async (file: File) => ({
      id: 'att-1',
      name: file.name,
      mimeType: file.type,
      kind: 'file' as const,
    }));
    fixture.componentRef.setInput('upload', upload);
    fixture.detectChanges();

    (
      fixture.componentInstance as unknown as { onFiles(files: File[]): void }
    ).onFiles([new File(['x'], 'contrato.pdf', { type: 'application/pdf' })]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(upload).toHaveBeenCalled();
    expect(el.querySelector('.mch-pending-chip')?.textContent).toContain('contrato.pdf');

    textarea(el).value = 'segue o contrato';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    const sent = engine.query.messagesOf('c1').at(-1)!;
    expect(sent.attachments?.[0].name).toBe('contrato.pdf');
    expect(el.querySelector('.mch-pending-chip')).toBeNull(); // limpou
  });

  it('menções digitadas viram ids no comando send', async () => {
    const { el, fixture, engine } = await render();
    textarea(el).value = 'viu isso, @Ana?';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    const sent = engine.query.messagesOf('c1').at(-1)!;
    expect(sent.mentions).toEqual(['ana']);
    expect(el.querySelector('.mch-mention')?.textContent).toBe('@Ana');
  });

  it('encaminhar envia cópia marcada para a conversa de destino', async () => {
    const other: Conversation = {
      id: 'c2',
      kind: 'channel',
      title: 'Outro canal',
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
    };
    const { el, fixture, engine } = await render({ conversations: [group, other] });
    action(fixture, el, 'Encaminhar')!.click();
    fixture.detectChanges();
    const select = el.querySelector<HTMLSelectElement>('.mch-forward-select')!;
    expect(select.options.length).toBe(1);
    select.value = 'c2';
    [...el.querySelectorAll<HTMLButtonElement>('.mch-forward-bar button')]
      .find((b) => b.textContent?.includes('Enviar'))!
      .click();
    fixture.detectChanges();

    const forwarded = engine.query.messagesOf('c2').at(-1)!;
    expect(forwarded.forwarded).toBe(true);
    expect(forwarded.text).toBe('relatório pronto?');
    expect(el.querySelector('.mch-forward-bar')).toBeNull(); // barra fechou
  });

  it('galeria 🗂 lista os anexos da conversa no lugar das mensagens', async () => {
    const { el, fixture } = await render({
      messages: [
        ...seed,
        {
          ...seed[0],
          id: 'com-anexo',
          attachments: [
            { id: 'a1', name: 'planta.png', mimeType: 'image/png', kind: 'image', url: 'blob:z' },
          ],
        },
      ],
    });
    const galleryBtn = () =>
      el.querySelector<HTMLButtonElement>('[title="Arquivos da conversa"]')!;
    galleryBtn().click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-gallery img')?.getAttribute('src')).toBe('blob:z');
    expect(el.querySelector('.mch-scroll')).toBeNull(); // vista trocada

    galleryBtn().click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-scroll')).toBeTruthy();
  });

  it('menu ⋮: membro vê participantes/sair, gestão só p/ quem gere; renomear executa', async () => {
    const { el, fixture } = await render(); // me = member
    // o ⋮ existe para MEMBRO também — ver participantes e sair são direitos
    // de quem participa, não de quem gere
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    const itensDoMembro = [...el.querySelectorAll('.mch-menu button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(itensDoMembro.some((t) => t?.includes('Participantes'))).toBe(true);
    expect(itensDoMembro.some((t) => t?.includes('Sair da conversa'))).toBe(true);
    expect(itensDoMembro.some((t) => t?.includes('Renomear'))).toBe(false);
    expect(itensDoMembro.some((t) => t?.includes('Arquivar'))).toBe(false);

    const admin = await render({
      conversations: [
        {
          ...group,
          participants: [
            { id: 'me', name: 'Eu', role: 'admin' },
            { id: 'ana', name: 'Ana', role: 'member' },
          ],
        },
      ],
    });
    admin.el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    admin.fixture.detectChanges();
    [...admin.el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Renomear'))!
      .click();
    admin.fixture.detectChanges();

    const input = admin.el.querySelector<HTMLInputElement>('.mch-rename-input')!;
    expect(input.value).toBe('Grupo Financeiro');
    input.value = 'Financeiro 2.0';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    admin.fixture.detectChanges();
    expect(admin.engine.query.conversation('c1')?.title).toBe('Financeiro 2.0');
    expect(admin.el.querySelector('h2')?.textContent).toContain('Financeiro 2.0');
  });

  it('fixar pelo cabeçalho; estourar o limite mostra aviso transitório', async () => {
    const extras: Conversation[] = [1, 2, 3].map((n) => ({
      id: `x${n}`,
      kind: 'channel',
      title: `Extra ${n}`,
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
      pinned: true,
    }));
    const { el, fixture, engine } = await render({
      conversations: [group, ...extras],
    });
    el.querySelector<HTMLButtonElement>('[title="Fixar no topo"]')!.click();
    fixture.detectChanges();
    expect(engine.query.conversation('c1')?.pinned).toBeFalsy(); // limite 3
    expect(el.querySelector('.mch-header-text p')?.textContent).toContain(
      'Limite de conversas fixadas',
    );

    engine.execute({ type: 'pinConversation', conversationId: 'x1', pinned: false });
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[title="Fixar no topo"]')!.click();
    fixture.detectChanges();
    expect(engine.query.conversation('c1')?.pinned).toBe(true);
    expect(el.querySelector('[title="Desafixar do topo"]')).toBeTruthy();
  });

  it('✨ resumo (F9): oculto sem a capability; com ela mostra e fecha a faixa', async () => {
    const { el, fixture } = await render();
    expect(el.querySelector('[title="Resumir conversa"]')).toBeNull();

    const summarize = vi.fn(async () => 'Resumo gerado pela IA do host');
    fixture.componentRef.setInput('summarize', summarize);
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('[title="Resumir conversa"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(summarize).toHaveBeenCalledWith('c1', expect.anything());
    expect(el.querySelector('.mch-summary-text')?.textContent).toContain(
      'Resumo gerado pela IA do host',
    );

    el.querySelector<HTMLButtonElement>('.mch-summary-head button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-summary')).toBeNull();
  });

  it('✨ resumo com falha vira aviso transitório, não quebra', async () => {
    const { el, fixture } = await render();
    fixture.componentRef.setInput(
      'summarize',
      vi.fn(async () => {
        throw new Error('gateway fora');
      }),
    );
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[title="Resumir conversa"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.mch-summary')).toBeNull();
    expect(el.querySelector('.mch-header-text p')?.textContent).toContain(
      'Não foi possível resumir agora.',
    );
  });

  it('hasMore mostra o botão de anteriores e emite loadOlder', async () => {
    const { el, fixture } = await render();
    fixture.componentRef.setInput('hasMore', true);
    fixture.detectChanges();
    let asked: string | undefined;
    fixture.componentInstance.loadOlder.subscribe((id: string) => (asked = id));
    el.querySelector<HTMLButtonElement>('.mch-older')!.click();
    expect(asked).toBe('c1');
  });

  // -- participantes ------------------------------------------------------

  const abrirParticipantes = (el: HTMLElement, fixture: { detectChanges(): void }) => {
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Participantes'))!
      .click();
    fixture.detectChanges();
  };

  it('participantes: MEMBRO vê a lista, sem seletor de papel nem remover', async () => {
    const { el, fixture } = await render(); // me = member
    abrirParticipantes(el, fixture);

    const pessoas = el.querySelectorAll('.mch-person');
    expect(pessoas).toHaveLength(2);
    expect(el.textContent).toContain('Ana');
    // papel vira etiqueta, não controle
    expect(el.querySelectorAll('.mch-person-role')).toHaveLength(0);
    expect(el.querySelectorAll('.mch-person-remove')).toHaveLength(0);
  });

  it('participantes: DONO muda papel e remove — nunca a si mesmo', async () => {
    const dono: Conversation = {
      ...group,
      participants: [
        { id: 'me', name: 'Eu', role: 'owner' },
        { id: 'ana', name: 'Ana', role: 'member' },
      ],
    };
    const { el, fixture, engine } = await render({ conversations: [dono] });
    abrirParticipantes(el, fixture);

    // um seletor só: o do OUTRO (mudar o próprio papel o core recusa)
    const seletores = el.querySelectorAll<HTMLSelectElement>('.mch-person-role');
    expect(seletores).toHaveLength(1);

    seletores[0].value = 'admin';
    seletores[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(engine.query.conversation('c1')?.participants[1].role).toBe('admin');

    // remover: só o outro aparece
    const remover = el.querySelectorAll<HTMLButtonElement>('.mch-person-remove');
    expect(remover).toHaveLength(1);
    remover[0].click();
    fixture.detectChanges();
    expect(engine.query.conversation('c1')?.participants.map((p) => p.id)).toEqual(['me']);
  });

  it('conceder DONO transfere: o antigo vira admin', async () => {
    const dono: Conversation = {
      ...group,
      participants: [
        { id: 'me', name: 'Eu', role: 'owner' },
        { id: 'ana', name: 'Ana', role: 'member' },
      ],
    };
    const { el, fixture, engine } = await render({ conversations: [dono] });
    abrirParticipantes(el, fixture);

    const seletor = el.querySelector<HTMLSelectElement>('.mch-person-role')!;
    seletor.value = 'owner';
    seletor.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const papeis = Object.fromEntries(
      engine.query.conversation('c1')!.participants.map((p) => [p.id, p.role]),
    );
    expect(papeis).toEqual({ me: 'admin', ana: 'owner' });
  });

  it('sair: membro sai e o painel avisa o host; DONO não recebe a opção', async () => {
    const { el, fixture, engine } = await render(); // me = member
    let saiu = '';
    fixture.componentInstance.left.subscribe((id: string) => (saiu = id));

    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Sair da conversa'))!
      .click();
    fixture.detectChanges();

    expect(saiu).toBe('c1');
    expect(engine.query.conversation('c1')?.participants.map((p) => p.id)).toEqual(['ana']);

    // dono não pode sair sem transferir (o core recusa) — então nem oferece
    const comoDono = await render({
      conversations: [
        { ...group, participants: [{ id: 'me', name: 'Eu', role: 'owner' }] },
      ],
    });
    comoDono.el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    comoDono.fixture.detectChanges();
    const itens = [...comoDono.el.querySelectorAll('.mch-menu button')].map((b) =>
      b.textContent?.trim(),
    );
    expect(itens.some((t) => t?.includes('Sair da conversa'))).toBe(false);
  });

  /* Quem administra é que adiciona (o core exige `manage-participants`);
     por isso a conversa aqui tem 'me' como admin. Com um membro comum o
     botão não aparece — teste próprio mais abaixo. */
  it('adicionar participante: sem capability nenhuma, sem botão', async () => {
    const admin: Conversation = {
      ...group,
      participants: [
        { id: 'me', name: 'Eu', role: 'admin' },
        { id: 'ana', name: 'Ana', role: 'member' },
      ],
    };
    const { el, fixture } = await render({ conversations: [admin] });
    abrirParticipantes(el, fixture);
    expect(el.querySelector('.mch-person-add')).toBeNull();

    let pedido = '';
    fixture.componentRef.setInput('addParticipant', (id: string) => (pedido = id));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.mch-person-add')!.click();
    expect(pedido).toBe('c1'); // o seletor do host continua tendo precedência
  });
  // -- menu da mensagem, rascunho e separador de dia -------------------------

  it('a seta abre UM menu por vez e Escape do backdrop fecha', async () => {
    const { el, fixture } = await render();
    const setas = [...el.querySelectorAll<HTMLButtonElement>('.mch-msg-more')];
    expect(setas).toHaveLength(2);

    setas[0].click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-msg-menu')).toHaveLength(1);
    expect(setas[0].getAttribute('aria-expanded')).toBe('true');

    setas[1].click(); // outra mensagem: a primeira fecha
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-msg-menu')).toHaveLength(1);
    expect(setas[0].getAttribute('aria-expanded')).toBe('false');

    el.querySelector<HTMLElement>('.mch-menu-backdrop')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-msg-menu')).toBeNull();
  });

  it('cancelar a confirmação NÃO apaga a mensagem', async () => {
    const { el, fixture, engine } = await render();
    action(fixture, el, 'Apagar')!.click();
    fixture.detectChanges();
    inOpenMenu(el, 'Cancelar')!.click();
    fixture.detectChanges();

    expect(engine.query.messagesOf('c1').find((m) => m.id === 'm2')?.deletedAt).toBeUndefined();
    expect(el.textContent).not.toContain('Mensagem apagada');
  });

  it('reagir pelo menu usa o emoji escolhido, não um fixo', async () => {
    const { el, fixture, engine } = await render();
    quickReact(fixture, el, '❤️')!.click();
    fixture.detectChanges();
    const reagida = engine.query.messagesOf('c1').find((m) => m.reactions?.length)!;
    expect(reagida.reactions![0].emoji).toBe('❤️');
  });

  /* Trocar de conversa e voltar perdia o texto digitado — o tipo de coisa
     que ninguém reporta como bug, só sente como "esse chat é ruim". */
  it('rascunho sobrevive à troca de conversa', async () => {
    const outra: Conversation = {
      id: 'c2',
      kind: 'channel',
      title: 'Outro',
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
    };
    const { el, fixture } = await render({ conversations: [group, outra] });

    const box = textarea(el);
    box.value = 'texto pela metade';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    fixture.detectChanges();

    fixture.componentRef.setInput('conversationId', 'c2');
    fixture.detectChanges();
    expect(textarea(el).value).toBe(''); // conversa nova: campo limpo

    fixture.componentRef.setInput('conversationId', 'c1');
    fixture.detectChanges();
    expect(textarea(el).value).toBe('texto pela metade');
  });

  it('enviar limpa o rascunho (não volta ao reabrir a conversa)', async () => {
    const outra: Conversation = {
      id: 'c2',
      kind: 'channel',
      title: 'Outro',
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
    };
    const { el, fixture } = await render({ conversations: [group, outra] });
    const box = textarea(el);
    box.value = 'vai embora';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();

    fixture.componentRef.setInput('conversationId', 'c2');
    fixture.detectChanges();
    fixture.componentRef.setInput('conversationId', 'c1');
    fixture.detectChanges();
    expect(textarea(el).value).toBe('');
  });

  /* "17:35" não diz de que dia; sem âncora a conversa longa vira parede. */
  it('separador de dia: um por dia, no começo de cada bloco', async () => {
    const { el } = await render({
      messages: [
        { ...seed[0], id: 'd1', createdAt: '2026-08-09T10:00:00Z' },
        { ...seed[1], id: 'd2', createdAt: '2026-08-09T11:00:00Z' },
        { ...seed[0], id: 'd3', createdAt: '2026-08-10T09:00:00Z' },
      ],
    });
    const dias = [...el.querySelectorAll('.mch-day')];
    expect(dias).toHaveLength(2); // dois dias, não três mensagens
    expect(dias[0].textContent).not.toBe(dias[1].textContent);
  });
  /* Silenciar é preferência PESSOAL: qualquer participante, inclusive em
     DM, onde não existe gestão nenhuma. */
  it('silenciar está no menu ⋮ mesmo sem papel de gestão (e em DM)', async () => {
    const dmConv: Conversation = {
      id: 'd1',
      kind: 'dm',
      participants: [
        { id: 'me', name: 'Eu' },
        { id: 'ana', name: 'Ana' },
      ],
    };
    const { el, fixture, engine } = await render({
      conversations: [dmConv],
      conversationId: 'd1',
      messages: [],
    });
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();

    const item = [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')].find((b) =>
      b.textContent!.includes('Silenciar'),
    );
    expect(item).toBeDefined();
    expect(
      [...el.querySelectorAll('.mch-menu button')].some((b) => b.textContent!.includes('Renomear')),
    ).toBe(false); // gestão continua fora

    item!.click();
    fixture.detectChanges();
    expect(engine.query.conversation('d1')?.muted).toBe(true);

    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    expect(
      [...el.querySelectorAll('.mch-menu button')].some((b) =>
        b.textContent!.includes('Reativar avisos'),
      ),
    ).toBe(true);
  });
  // -- janela de renderização -------------------------------------------------

  const muitas = (n: number, conversationId = 'c1'): ChatMessage[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `b${i}`,
      conversationId,
      authorId: i % 2 ? 'ana' : 'me',
      text: `mensagem ${i}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 9, 0, i)).toISOString(),
      status: 'sent' as const,
    }));

  /* A janela existe porque o painel cola no fim: o relayout de uma conversa
     longa seria pago a cada mensagem nova. */
  it('só as últimas 200 vão ao DOM, e são MESMO as últimas', async () => {
    const { el } = await render({ messages: muitas(500) });
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(200);
    expect(el.textContent).toContain('mensagem 499');
    expect(el.textContent).not.toContain('mensagem 299');
  });

  it('"anteriores" revela o que já está na memória ANTES de pedir ao host', async () => {
    const { el, fixture } = await render({ messages: muitas(500) });
    const pedidos: string[] = [];
    fixture.componentInstance.loadOlder.subscribe((id: string) => pedidos.push(id));

    el.querySelector<HTMLButtonElement>('.mch-older')!.click();
    fixture.detectChanges();

    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(400);
    expect(pedidos).toEqual([]); // nada foi pedido ao host: já estava aqui
  });

  it('esgotada a memória local, "anteriores" passa a pedir ao host', async () => {
    const { el, fixture } = await render({ messages: muitas(250) });
    const pedidos: string[] = [];
    fixture.componentInstance.loadOlder.subscribe((id: string) => pedidos.push(id));
    fixture.componentRef.setInput('hasMore', true);
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('.mch-older')!.click(); // revela as 50
    fixture.detectChanges();
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(250);
    expect(pedidos).toEqual([]);

    el.querySelector<HTMLButtonElement>('.mch-older')!.click(); // agora sim
    fixture.detectChanges();
    expect(pedidos).toEqual(['c1']);
  });

  /* O host manda rolar até a mensagem do aviso/busca; se ela estiver fora
     da janela, o elemento não existe e o destaque falha em silêncio. */
  it('destaque em mensagem ANTIGA estica a janela para incluí-la', async () => {
    const { el, fixture } = await render({ messages: muitas(500) });
    expect(el.querySelector('[data-message-id="b10"]')).toBeNull();

    fixture.componentRef.setInput('highlightMessageId', 'b10');
    fixture.detectChanges();

    expect(el.querySelector('[data-message-id="b10"]')).toBeTruthy();
  });

  it('trocar de conversa recomeça a janela', async () => {
    const outra: Conversation = {
      id: 'c2',
      kind: 'channel',
      title: 'Outro',
      participants: [{ id: 'me', name: 'Eu', role: 'member' }],
    };
    const { el, fixture } = await render({
      conversations: [group, outra],
      messages: [...muitas(500), ...muitas(500, 'c2')],
    });
    el.querySelector<HTMLButtonElement>('.mch-older')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(400);

    fixture.componentRef.setInput('conversationId', 'c2');
    fixture.detectChanges();
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(200);
  });

  it('conversa curta não ganha botão de anteriores', async () => {
    const { el } = await render({ messages: muitas(20) });
    expect(el.querySelector('.mch-older')).toBeNull();
  });
  // -- visualizador de imagem -------------------------------------------------

  const comImagens: ChatMessage[] = [
    {
      id: 'i1',
      conversationId: 'c1',
      authorId: 'ana',
      text: '',
      createdAt: '2026-08-09T10:00:00Z',
      attachments: [
        { id: 'a1', name: 'planta.png', mimeType: 'image/png', kind: 'image', url: 'blob:a1' },
      ],
    },
    {
      id: 'i2',
      conversationId: 'c1',
      authorId: 'me',
      text: '',
      createdAt: '2026-08-09T10:05:00Z',
      attachments: [
        { id: 'a2', name: 'foto.webp', mimeType: 'image/webp', kind: 'image', url: 'blob:a2' },
        { id: 'a3', name: 'contrato.pdf', mimeType: 'application/pdf', kind: 'file', url: 'blob:a3' },
      ],
    },
  ];

  /* A imagem é BOTÃO, não <img> com (click): ampliar é ação, e ação
     precisa ser alcançável por Tab e responder a Enter. */
  it('clicar na imagem abre o visualizador; o documento não é imagem', async () => {
    const { el, fixture } = await render({ messages: comImagens });
    expect(el.querySelector('.mch-viewer')).toBeNull();

    const botoes = el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn');
    expect(botoes).toHaveLength(2); // o PDF não vira botão de imagem

    botoes[0].click();
    fixture.detectChanges();
    const viewer = el.querySelector('.mch-viewer')!;
    expect(viewer).toBeTruthy();
    expect(viewer.querySelector('img')?.getAttribute('src')).toBe('blob:a1');
    expect(viewer.textContent).toContain('planta.png');
    expect(viewer.textContent).toContain('1 de 2'); // só as imagens contam
  });

  it('as setas andam entre as imagens e param nas pontas', async () => {
    const { el, fixture } = await render({ messages: comImagens });
    el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn')[0].click();
    fixture.detectChanges();

    const proxima = () => el.querySelector<HTMLButtonElement>('.mch-viewer-next')!;
    const anterior = () => el.querySelector<HTMLButtonElement>('.mch-viewer-prev')!;

    proxima().click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer img')?.getAttribute('src')).toBe('blob:a2');

    proxima().click(); // na ponta: não circula
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer img')?.getAttribute('src')).toBe('blob:a2');

    anterior().click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer img')?.getAttribute('src')).toBe('blob:a1');
  });

  it('fecha pelo fundo e pelo Esc, mas não ao clicar na própria imagem', async () => {
    const { el, fixture } = await render({ messages: comImagens });
    el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn')[0].click();
    fixture.detectChanges();

    el.querySelector<HTMLImageElement>('.mch-viewer-image')!.click(); // na imagem: fica
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer')).toBeTruthy();

    el.querySelector<HTMLElement>('.mch-viewer')!.click(); // no fundo: fecha
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer')).toBeNull();

    el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn')[0].click();
    fixture.detectChanges();
    el.querySelector<HTMLElement>('.mch-viewer')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    fixture.detectChanges();
    expect(el.querySelector('.mch-viewer')).toBeNull();
  });

  /* O atributo `download` é IGNORADO em URL de outra origem — o navegador
     navega e o usuário perde a conversa de vista. Por isso o blob. */
  it('baixar busca o conteúdo e entrega um blob com o nome do arquivo', async () => {
    const { el, fixture } = await render({ messages: comImagens });
    el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn')[0].click();
    fixture.detectChanges();

    const blob = new Blob(['x'], { type: 'image/png' });
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, blob: async () => blob });
    vi.stubGlobal('fetch', fetchSpy);
    const criado = vi.fn().mockReturnValue('blob:baixado');
    vi.stubGlobal('URL', { createObjectURL: criado, revokeObjectURL: vi.fn() });
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    el.querySelector<HTMLButtonElement>('.mch-viewer-bar button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fetchSpy).toHaveBeenCalledWith('blob:a1');
    expect(criado).toHaveBeenCalledWith(blob);
    const anchor = clique.mock.instances[0] as HTMLAnchorElement;
    expect(anchor.download).toBe('planta.png'); // extensão preservada
    expect(el.querySelector('.mch-viewer-error')).toBeNull();

    clique.mockRestore();
    vi.unstubAllGlobals();
  });

  it('sem CORS o download avisa e abre em aba nova, sem travar a tela', async () => {
    const { el, fixture } = await render({ messages: comImagens });
    el.querySelectorAll<HTMLButtonElement>('.mch-att-image-btn')[0].click();
    fixture.detectChanges();

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('CORS')),
    );
    const abrir = vi.fn();
    vi.stubGlobal('open', abrir);

    el.querySelector<HTMLButtonElement>('.mch-viewer-bar button')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('.mch-viewer-error')?.textContent).toContain('Não foi possível baixar');
    expect(abrir).toHaveBeenCalledWith('blob:a1', '_blank', 'noopener');
    expect(el.querySelector('.mch-viewer')).toBeTruthy(); // continua aberto

    vi.unstubAllGlobals();
  });
  // -- saídas -----------------------------------------------------------------

  /* O painel de participantes tem fechar no próprio cabeçalho. */
  it('participantes: fecha pelo próprio painel, sem voltar ao ⋮', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Participantes'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-people')).toBeTruthy();

    el.querySelector<HTMLButtonElement>('.mch-people-head button')!.click();
    fixture.detectChanges();

    expect(el.querySelector('.mch-people')).toBeNull();
    expect(el.querySelector('.mch-scroll')).toBeTruthy(); // voltou à conversa
  });

  // -- teto de anexo ----------------------------------------------------------

  /** `size` forjado: materializar 30 MB em memória só para comparar um
   *  número seria desperdício. */
  const comTamanho = (nome: string, bytes: number): File => {
    const arquivo = new File([new Uint8Array(1)], nome, { type: 'image/png' });
    Object.defineProperty(arquivo, 'size', { value: bytes });
    return arquivo;
  };

  /** Entra pelo caminho REAL: o output do composer, que o painel escuta. */
  async function comUpload(options?: { max?: number; falhar?: boolean }) {
    const enviados: string[] = [];
    const { el, fixture } = await render();
    fixture.componentRef.setInput('upload', async (file: File) => {
      if (options?.falhar) throw new Error('sem rede');
      enviados.push(file.name);
      return { id: file.name, name: file.name, mimeType: file.type, kind: 'image' as const };
    });
    if (options?.max !== undefined) fixture.componentRef.setInput('maxAttachmentBytes', options.max);
    fixture.detectChanges();

    const composer = fixture.debugElement.query(By.directive(MosChatComposer))
      .componentInstance as MosChatComposer;
    const escolher = async (...arquivos: File[]) => {
      composer.filesPicked.emit(arquivos);
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { el, fixture, enviados, escolher };
  }

  /* Sem a checagem, a pessoa escolhe o arquivo, espera o upload INTEIRO e
     só então o servidor recusa. */
  it('arquivo acima do teto é recusado ANTES de subir, dizendo qual e quanto', async () => {
    const { el, enviados, escolher } = await comUpload();
    await escolher(comTamanho('gigante.png', 30 * 1024 * 1024));

    expect(enviados).toEqual([]); // nada subiu
    expect(el.textContent).toContain('gigante.png');
    expect(el.textContent).toContain('25 MB'); // o teto aparece na mensagem
  });

  it('arquivo dentro do teto sobe normalmente', async () => {
    const { enviados, escolher } = await comUpload();
    await escolher(comTamanho('ok.png', 2 * 1024 * 1024));
    expect(enviados).toEqual(['ok.png']);
  });

  it('o host ajusta o teto — e 0 desliga a checagem do cliente', async () => {
    const apertado = await comUpload({ max: 1024 });
    await apertado.escolher(comTamanho('medio.png', 5000));
    expect(apertado.enviados).toEqual([]);

    const semLimite = await comUpload({ max: 0 });
    await semLimite.escolher(comTamanho('enorme.png', 900 * 1024 * 1024));
    expect(semLimite.enviados).toEqual(['enorme.png']);
  });

  /* Falha de upload era silenciosa: o chip não aparecia e o usuário ficava
     sem saber se o arquivo tinha ido. */
  it('upload que falha avisa, em vez de sumir calado', async () => {
    const { el, escolher } = await comUpload({ falhar: true });
    await escolher(comTamanho('foto.png', 1024));
    expect(el.textContent).toContain('Não foi possível enviar foto.png');
  });

  /* O servidor manda uma frase pronta para o usuário; mostrá-la é melhor
     do que repetir o aviso genérico. */
  it('mostra o motivo do SERVIDOR quando ele manda um', async () => {
    const { el, fixture } = await render();
    fixture.componentRef.setInput('upload', async () => {
      throw Object.assign(new Error('chat-api POST /attachments: HTTP 400'), {
        reason: 'Anexo excede o limite de 25 MB.',
      });
    });
    fixture.detectChanges();
    const composer = fixture.debugElement.query(By.directive(MosChatComposer))
      .componentInstance as MosChatComposer;
    composer.filesPicked.emit([comTamanho('foto.png', 1024)]);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.textContent).toContain('Anexo excede o limite de 25 MB.');
    // e NUNCA o texto técnico do Error
    expect(el.textContent).not.toContain('HTTP 400');
  });

  /* Um grande no meio de vários não pode derrubar os outros. */
  it('recusa só o que passa do teto; os demais sobem', async () => {
    const { enviados, escolher } = await comUpload();
    await escolher(
      comTamanho('a.png', 1024),
      comTamanho('grande.png', 40 * 1024 * 1024),
      comTamanho('b.png', 2048),
    );
    expect(enviados).toEqual(['a.png', 'b.png']);
  });
});

/*
 * O painel avulso tem capability + features, como a tela: com o diretório
 * (`listUsers`) ele adiciona participante pelo seletor da lib, sem o host
 * escrever seletor próprio.
 */
describe('MosChatConversationPanel — participantes e features', () => {
  const diretorio = async (query: string) =>
    [
      { id: 'ana', name: 'Ana' },
      { id: 'bruno', name: 'Bruno Lima' },
      { id: 'me', name: 'Eu' },
    ].filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));

  const abrirParticipantes = async (
    fixture: ComponentFixture<MosChatConversationPanel>,
    el: HTMLElement,
  ) => {
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Participantes'))!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  /** 'me' como admin: o core exige `manage-participants` para adicionar. */
  const comGestao = [
    {
      ...group,
      participants: [
        { id: 'me', name: 'Eu', role: 'admin' as const },
        { id: 'ana', name: 'Ana', role: 'member' as const },
      ],
    },
  ];

  it('sem diretório e sem função do host, o botão de adicionar NÃO existe', async () => {
    const { fixture, el } = await render({ conversations: comGestao });
    await abrirParticipantes(fixture, el);
    expect(el.querySelector('.mch-person-add')).toBeNull();
  });

  it('com o diretório, o painel adiciona SOZINHO — sem o host escrever seletor', async () => {
    const { fixture, el, engine } = await render({
      conversations: comGestao,
      inputs: { listUsers: diretorio },
    });
    await abrirParticipantes(fixture, el);

    el.querySelector<HTMLButtonElement>('.mch-person-add')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // nem eu nem quem já está na conversa (Ana) são oferecidos
    const oferecidos = [...el.querySelectorAll('.mch-pick-person')].map((p) =>
      p.textContent!.trim(),
    );
    expect(oferecidos).toEqual(['Bruno Lima']);

    el.querySelector<HTMLButtonElement>('.mch-pick-person')!.click();
    fixture.detectChanges();

    const conversa = engine.state.conversations.find((c) => c.id === 'c1');
    expect(conversa?.participants.map((p) => p.id).sort()).toEqual(['ana', 'bruno', 'me']);
    expect(el.querySelector('.mch-pick-person')).toBeNull(); // o seletor fecha
  });

  it('a função do HOST tem precedência sobre o seletor da lib', async () => {
    const doHost = vi.fn();
    const { fixture, el } = await render({
      conversations: comGestao,
      inputs: { listUsers: diretorio, addParticipant: doHost },
    });
    await abrirParticipantes(fixture, el);

    el.querySelector<HTMLButtonElement>('.mch-person-add')!.click();
    fixture.detectChanges();

    expect(doHost).toHaveBeenCalledWith('c1');
    expect(el.querySelector('.mch-picker')).toBeNull(); // o nosso não abriu
  });

  /* O core exige owner/admin (`manage-participants`): para um membro comum
     o botão não aparece. */
  it('membro comum não vê o botão, nem com diretório', async () => {
    const { fixture, el } = await render({ inputs: { listUsers: diretorio } });
    await abrirParticipantes(fixture, el);
    expect(el.querySelector('.mch-person-add')).toBeNull();
  });

  it('features.addParticipant desliga a ação mesmo tendo diretório', async () => {
    const { fixture, el } = await render({
      conversations: comGestao,
      inputs: { listUsers: diretorio, features: { addParticipant: false } },
    });
    await abrirParticipantes(fixture, el);
    expect(el.querySelector('.mch-person-add')).toBeNull();
  });

  /* Feature é "eu quero", capability é "eu consigo": aqui o painel CONSEGUE
     tudo e mesmo assim o host desliga o que não quer na interface. */
  it('features desliga os itens do menu da conversa', async () => {
    const { fixture, el } = await render({
      inputs: {
        features: {
          participants: false,
          mute: false,
          rename: false,
          archive: false,
          leave: false,
        },
      },
    });
    el.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();

    const itens = [...el.querySelectorAll('.mch-menu button')].map((b) => b.textContent!.trim());
    expect(itens).toEqual([]);
  });

  it('features desliga fixar e a galeria no cabeçalho', async () => {
    const { el } = await render({ inputs: { features: { pin: false, files: false } } });
    expect(el.querySelector('[title="Fixar no topo"]')).toBeNull();
    expect(el.querySelector('[title="Arquivos da conversa"]')).toBeNull();

    const { el: ligado } = await render();
    expect(ligado.querySelector('[title="Fixar no topo"]')).toBeTruthy();
    expect(ligado.querySelector('[title="Arquivos da conversa"]')).toBeTruthy();
  });
});

/*
 * TRANSCRIÇÃO DE ÁUDIO (0.21.0) — capability do host: o modelo de fala
 * mora no servidor dele, junto com o arquivo. Não há caminho de navegador
 * (a Web Speech API escuta o microfone ao vivo, não transcreve gravação).
 */
describe('MosChatConversationPanel — transcrição de áudio', () => {
  const comAudio: ChatMessage[] = [
    {
      id: 'v1',
      conversationId: 'c1',
      authorId: 'ana',
      text: '',
      createdAt: '2026-08-13T10:00:00Z',
      attachments: [
        { id: 'att-1', name: 'audio.webm', mimeType: 'audio/webm', kind: 'audio', url: 'blob:x' },
      ],
    },
  ];

  const botao = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.mch-transcribe');

  it('sem a capability, o botão não existe', async () => {
    const { el } = await render({ messages: comAudio });
    expect(el.querySelector('.mch-att-audio')).toBeTruthy(); // o áudio está lá
    expect(botao(el)).toBeNull();
  });

  it('transcreve e mostra o texto na bolha', async () => {
    const transcrever = vi.fn(async () => 'a proposta travou no desconto');
    const { fixture, el } = await render({
      messages: comAudio,
      inputs: { transcribeAudio: transcrever },
    });

    botao(el)!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-transcribing')?.textContent).toContain('Transcrevendo');
    expect(el.querySelector('.mch-transcript')).toBeNull(); // ainda não há texto

    await fixture.whenStable();
    fixture.detectChanges();
    expect(transcrever).toHaveBeenCalledWith(comAudio[0].attachments![0]);
    expect(el.querySelector('.mch-transcript')?.textContent).toContain('travou no desconto');
  });

  it('falha vira convite a tentar de novo, não silêncio', async () => {
    const transcrever = vi.fn(async () => {
      throw new Error('gateway fora');
    });
    const { fixture, el } = await render({
      messages: comAudio,
      inputs: { transcribeAudio: transcrever },
    });

    botao(el)!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(botao(el)?.textContent).toContain('Tentar de novo');

    botao(el)!.click(); // e tentar de novo REALMENTE tenta
    expect(transcrever).toHaveBeenCalledTimes(2);
  });

  /* Texto vazio é falha do ponto de vista de quem pediu: mostrar um branco
     na bolha pareceria defeito. */
  it('resposta vazia é tratada como falha', async () => {
    const { fixture, el } = await render({
      messages: comAudio,
      inputs: { transcribeAudio: async () => '   ' },
    });
    botao(el)!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(botao(el)?.textContent).toContain('Tentar de novo');
  });

  /* Transcrever custa (é um modelo de fala do outro lado): clicar duas
     vezes enquanto roda não pode disparar dois pedidos. */
  it('clique repetido durante a transcrição NÃO dispara de novo', async () => {
    let liberar: (t: string) => void = () => undefined;
    const transcrever = vi.fn(() => new Promise<string>((r) => (liberar = r)));
    const { fixture, el } = await render({
      messages: comAudio,
      inputs: { transcribeAudio: transcrever },
    });

    botao(el)!.click();
    fixture.detectChanges();
    fixture.componentInstance['runTranscribe'](comAudio[0].attachments![0]);
    expect(transcrever).toHaveBeenCalledTimes(1);

    liberar('pronto');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.mch-transcript')?.textContent).toContain('pronto');
  });
});
