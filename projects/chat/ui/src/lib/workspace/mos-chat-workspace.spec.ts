import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { Conversation, createChat } from '@mosaicoo/chat/core';

import { MosChatWorkspace, WorkspaceLayout } from './mos-chat-workspace';

const conversations: Conversation[] = [
  {
    id: 'c1',
    kind: 'channel',
    title: 'Financeiro',
    participants: [{ id: 'me', name: 'Eu', role: 'member' }],
  },
  {
    id: 'dm1',
    kind: 'dm',
    participants: [
      { id: 'me', name: 'Eu' },
      { id: 'ana', name: 'Ana Prado' },
    ],
  },
  {
    id: 'c2',
    kind: 'channel',
    title: 'Operação',
    participants: [{ id: 'me', name: 'Eu', role: 'member' }],
  },
];

async function render(layout: WorkspaceLayout) {
  const engine = createChat({ currentUserId: 'me', conversations });
  await TestBed.configureTestingModule({ imports: [MosChatWorkspace] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatWorkspace);
  fixture.componentRef.setInput('engine', engine);
  fixture.componentRef.setInput('layout', layout);
  fixture.detectChanges();
  const emitted: WorkspaceLayout[] = [];
  fixture.componentInstance.layoutChange.subscribe((l: WorkspaceLayout) => emitted.push(l));
  return { fixture, el: fixture.nativeElement as HTMLElement, emitted };
}

const tool = (el: HTMLElement, pane: number, title: string) =>
  el
    .querySelectorAll('.mch-pane')
    [pane]?.querySelector<HTMLButtonElement>(`.mch-pane-tools button[title="${title}"]`);

describe('MosChatWorkspace', () => {
  it('renderiza um painel por pane, com título (DM herda o do outro)', async () => {
    const { el } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'dm1', size: 'S' },
      ],
    });
    const panes = el.querySelectorAll('.mch-pane');
    expect(panes).toHaveLength(2);
    expect(panes[0].querySelector('.mch-pane-title')?.textContent).toContain('Financeiro');
    expect(panes[1].querySelector('.mch-pane-title')?.textContent).toContain('Ana Prado');
    expect(panes[0].querySelector('mos-chat-conversation-panel')).toBeTruthy();
    expect(panes[0].classList).toContain('mch-size-m');
    expect(panes[1].classList).toContain('mch-size-s');
  });

  it('aumentar/diminuir emite layoutChange e respeita os limites S/L', async () => {
    // DOIS painéis: com um só não há tamanho (ver o teste do modo solo)
    const { el, emitted } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'dm1', size: 'M' },
      ],
    });
    tool(el, 0, 'Aumentar')!.click();
    expect(emitted.at(-1)?.panes[0].size).toBe('L');

    tool(el, 0, 'Diminuir')!.click();
    expect(emitted.at(-1)?.panes[0].size).toBe('S'); // M − 1

    const { el: maxed } = await render2({
      panes: [
        { conversationId: 'c1', size: 'L' },
        { conversationId: 'dm1', size: 'M' },
      ],
    });
    expect(tool(maxed, 0, 'Aumentar')!.disabled).toBe(true);

    async function render2(layout: WorkspaceLayout) {
      TestBed.resetTestingModule();
      return render(layout);
    }
  });

  it('UMA conversa ocupa o workspace inteiro e some com os tamanhos', async () => {
    const { el, fixture } = await render({ panes: [{ conversationId: 'c1', size: 'S' }] });

    // o host recebe a marca que a CSS usa para esticar a grade
    expect((fixture.nativeElement as HTMLElement).classList).toContain('mch-solo');
    // tamanho não faz sentido sem com quem dividir espaço
    expect(tool(el, 0, 'Aumentar')).toBeFalsy();
    expect(tool(el, 0, 'Diminuir')).toBeFalsy();
    // fechar continua: é como se volta ao estado vazio
    expect(tool(el, 0, 'Fechar')).toBeTruthy();
  });

  it('a partir de dois painéis os tamanhos voltam', async () => {
    const { el, fixture } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'c2', size: 'M' },
      ],
    });
    expect((fixture.nativeElement as HTMLElement).classList).not.toContain('mch-solo');
    expect(tool(el, 0, 'Aumentar')).toBeTruthy();
    expect(tool(el, 1, 'Diminuir')).toBeTruthy();
  });

  it('fechar remove o pane do layout emitido', async () => {
    const { el, emitted } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'dm1', size: 'M' },
      ],
    });
    tool(el, 0, 'Fechar')!.click();
    expect(emitted.at(-1)?.panes.map((p) => p.conversationId)).toEqual(['dm1']);
  });

  it('drop do CDK reordena os panes (grid com handle no cabeçalho)', async () => {
    const { fixture, el, emitted } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'dm1', size: 'M' },
        { conversationId: 'c2', size: 'M' },
      ],
    });
    // estrutura CDK montada: drop list mixed + um cdkDrag por pane
    expect(el.querySelector('.mch-grid.cdk-drop-list')).toBeTruthy();
    expect(el.querySelectorAll('.mch-pane.cdk-drag')).toHaveLength(3);

    // o gesto em si é coberto por E2E; aqui validamos o contrato do drop
    (
      fixture.componentInstance as unknown as {
        onDropped(e: { previousIndex: number; currentIndex: number }): void;
      }
    ).onDropped({ previousIndex: 0, currentIndex: 2 });
    expect(emitted.at(-1)?.panes.map((p) => p.conversationId)).toEqual(['dm1', 'c2', 'c1']);
  });

  it('estado vazio convida a abrir pela lista', async () => {
    const { el } = await render({ panes: [] });
    expect(el.textContent).toContain('Nenhuma conversa aberta');
  });

  it('painel de conversa inexistente (layout velho do host) não renderiza e some do layout', async () => {
    // duas conversas VÁLIDAS + a órfã: assim sobram dois painéis e os
    // controles de tamanho existem (com um só, o modo solo os esconde)
    const { el, emitted } = await render({
      panes: [
        { conversationId: 'c1', size: 'M' },
        { conversationId: 'canal-apagado', size: 'M' },
        { conversationId: 'c2', size: 'M' },
      ],
    });
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);
    expect(el.textContent).not.toContain('canal-apagado');

    tool(el, 0, 'Aumentar')!.click(); // qualquer mudança limpa o layout
    expect(emitted.at(-1)?.panes.map((p) => p.conversationId)).toEqual(['c1', 'c2']);
  });
});
