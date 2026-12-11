import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { createChat } from '@mosaicoo/chat/core';

import { App } from './app';
import { DemoAssistant } from './demo-assistant';

/** Botão da barra da TELA do produto (criar, alternar modo) por texto. */
const barButton = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('.mch-bar button')].find(
    (b) => b.textContent?.trim() === text,
  )!;

/**
 * O produto abre em UMA conversa (padrão desde a 0.19.0). Os testes que
 * exercitam o WORKSPACE (painéis lado a lado, tamanho, fechar) ligam o
 * modo explicitamente — o mesmo que fazem os specs da lib.
 */
const ligarMulti = (el: HTMLElement, fixture: { detectChanges(): void }) => {
  el.querySelector<HTMLButtonElement>('.mch-seg button[aria-label="Várias conversas"]')!.click();
  fixture.detectChanges();
};

/** Botão da topbar do host por TEXTO (a ordem muda quando entram sino/busca). */
const simulateRemote = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLButtonElement>('.shell-actions button')].find((b) =>
    b.textContent?.includes('Simular remota'),
  )!;

describe('App (playground)', () => {
  beforeEach(() => localStorage.clear()); // layout persistido não vaza entre testes

  async function render() {
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('renderiza a central: lista com 6 conversas e o grupo aberto em UMA conversa', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.mch-item')).toHaveLength(6);
    // padrão: painel puro, sem grade
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0);
    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
    expect(el.querySelector('mos-chat-conversation-panel .mch-header')?.textContent).toContain(
      'Grupo · Central de Conversas',
    );
    expect(el.querySelectorAll('mos-chat-message')).toHaveLength(5);
    expect(el.querySelector('.mch-quote')).toBeTruthy(); // m3 cita m1
    expect(el.querySelectorAll('.mch-att-image-btn')).toHaveLength(2); // m5 leva 2 imagens
  });

  it('clicar na lista ABRE mais um painel (multi-conversa); repetir não duplica', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    ligarMulti(el, fixture);
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(1); // o grupo do layout salvo
    const dmItem = [...el.querySelectorAll<HTMLButtonElement>('.mch-item')].find((b) =>
      b.textContent?.includes('Rafael Moreira'),
    )!;
    dmItem.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);
    expect(el.textContent).toContain('Lucas, conseguiu ver a proposta que te mandei?');

    dmItem.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2); // sem duplicar
  });

  it('redimensionar e fechar persistem o layout no localStorage', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    ligarMulti(el, fixture);

    // com UM painel não há tamanho — ele já ocupa o workspace todo.
    // Abre um segundo pela lista para os controles existirem.
    el.querySelectorAll<HTMLElement>('.mch-item')[1].click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(2);

    el.querySelector<HTMLButtonElement>('.mch-pane-tools button[title="Aumentar"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-pane')?.classList).toContain('mch-size-l');

    const saved = JSON.parse(localStorage.getItem('mch-demo-layout-u-lucas')!);
    expect(saved.panes[0].size).toBe('L');

    // fecha os dois: o último clique leva ao estado vazio
    el.querySelector<HTMLButtonElement>('.mch-pane-tools button[title="Fechar"]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.mch-pane-tools button[title="Fechar"]')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-pane')).toHaveLength(0);
    expect(el.textContent).toContain('Nenhuma conversa aberta');
  });

  it('composer do painel envia e a bolha confirma com ✓', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    const box = el.querySelector<HTMLTextAreaElement>('textarea')!;
    box.value = 'mensagem do teste';
    el.querySelector<HTMLButtonElement>('.mch-send')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const bubbles = el.querySelectorAll('mos-chat-message');
    const last = bubbles[bubbles.length - 1];
    expect(last.textContent).toContain('mensagem do teste');
    expect(last.textContent).toContain('✓');
  });

  it('broadcast: membro comum vê aviso no lugar do composer', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    [...el.querySelectorAll<HTMLButtonElement>('.mch-item')]
      .find((b) => b.textContent?.includes('Avisos da Coordenação'))!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.textContent).toContain('Somente administradores publicam neste canal.');
  });

  it('governança: novo grupo pela tela abre painel; arquivar pelo ⋮ esconde da lista', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    ligarMulti(el, fixture);

    // a criação é da TELA: seletor de pessoas do diretório do host
    barButton(el, 'Novo grupo').click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('.mch-pick-person')][0].click();
    fixture.detectChanges();
    const nome = el.querySelector<HTMLInputElement>('.mch-field')!;
    nome.value = 'Setor 1';
    nome.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    [...el.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === 'Criar')!
      .click();
    fixture.detectChanges();

    expect(el.querySelectorAll('.mch-item')).toHaveLength(7); // 6 do seed + o novo
    const panes = el.querySelectorAll('.mch-pane');
    expect(panes).toHaveLength(2);
    expect(el.textContent).toContain('Setor 1');

    // arquivar via menu do painel novo (sou owner do canal criado)
    const newPane = panes[panes.length - 1];
    newPane.querySelector<HTMLButtonElement>('[title="Opções da conversa"]')!.click();
    fixture.detectChanges();
    [...newPane.querySelectorAll<HTMLButtonElement>('.mch-menu button')]
      .find((b) => b.textContent?.includes('Arquivar'))!
      .click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(6); // sumiu da lista
    expect(el.textContent).toContain('Conversa arquivada.');

    // o filtro de arquivadas é da TELA, não da casca da demo
    el.querySelector<HTMLButtonElement>('.mch-chip')!.click(); // filtro "Arquivadas"
    fixture.detectChanges();
    expect(el.querySelectorAll('.mch-item')).toHaveLength(7); // a arquivada reaparece
    expect(el.querySelector('.mch-item.mch-archived')).toBeTruthy();
  });

  it('padrão: uma conversa — painel puro, sem barra de grade; trocar não acumula', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    const unica = el.querySelector<HTMLButtonElement>('.mch-seg button[aria-label="Uma conversa"]')!;
    expect(unica.getAttribute('aria-pressed')).toBe('true');

    const itens = [...el.querySelectorAll<HTMLElement>('.mch-item')];
    itens[1].click();
    fixture.detectChanges();
    itens[2].click();
    fixture.detectChanges();

    expect(el.querySelectorAll('mos-chat-conversation-panel')).toHaveLength(1);
    expect(el.querySelector('.mch-pane-bar')).toBeNull();
  });

  it('sino do topbar: aviso pendente abre a conversa e destaca a mensagem', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    // o DM não está aberto no workspace → mensagem remota vira aviso
    simulateRemote(el).click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-bell-badge')?.textContent?.trim()).toBe('1');

    el.querySelector<HTMLButtonElement>('.mch-bell')!.click();
    fixture.detectChanges();
    const item = el.querySelector<HTMLButtonElement>('.mch-notif-item')!;
    expect(item.textContent).toContain('Rafael Moreira');
    item.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    // o DM abriu (no modo único, TROCA o painel) e a mensagem ficou destacada; o sino zerou
    const cabecalhos = [...el.querySelectorAll('mos-chat-conversation-panel .mch-header')].map(
      (h) => h.textContent?.trim(),
    );
    expect(cabecalhos.some((t) => t?.includes('Rafael Moreira'))).toBe(true);
    expect(el.querySelector('.mch-row-highlight')).toBeTruthy();
    expect(el.querySelector('.mch-bell-badge')).toBeNull();
  });

  it('mensagem remota simulada acende o badge da conversa não aberta', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.mch-badge')?.textContent?.trim()).toBe('1');

    simulateRemote(el).click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-badge')?.textContent?.trim()).toBe('2');
  });

  it('resumo (F9): ✨ no painel gera o resumo pela capability da demo', async () => {
    const fixture = await render();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('[title="Resumir conversa"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-summary')?.textContent).toContain('Resumindo…');

    await new Promise((resolve) => setTimeout(resolve, 500)); // latência simulada
    fixture.detectChanges();
    expect(el.querySelector('.mch-summary-text')?.textContent).toContain(
      'resumo de demonstração',
    );
  });
});

describe('DemoAssistant (F9)', () => {
  it('responde em streaming: typing → shell → fatias acumulando até o texto final', () => {
    vi.useFakeTimers();
    const engine = createChat({
      currentUserId: 'me',
      conversations: [
        {
          id: 'ai',
          kind: 'ai',
          participants: [
            { id: 'me', name: 'Eu' },
            { id: 'bot', name: 'Bot' },
          ],
        },
      ],
    });
    const assistant = new DemoAssistant(engine, 'ai', 'bot', 'me');
    const typing = vi.fn();
    engine.on('after:remote', (event) => event.type === 'typing' && typing());

    engine.execute({ type: 'send', conversationId: 'ai', text: 'olá, assistente' });
    vi.advanceTimersByTime(400);
    expect(typing).toHaveBeenCalled(); // "digitando…" antes do shell

    vi.advanceTimersByTime(600);
    expect(engine.query.messagesOf('ai')).toHaveLength(2); // shell chegou

    vi.advanceTimersByTime(200); // só as primeiras fatias
    const partial = engine.query.messagesOf('ai').at(-1)!.text ?? '';

    vi.advanceTimersByTime(20_000); // stream completo
    const reply = engine.query.messagesOf('ai').at(-1)!;
    expect(reply.authorId).toBe('bot');
    expect(reply.text).toContain('assistente de demonstração');
    expect(reply.text!.length).toBeGreaterThan(partial.length); // acumulou

    assistant.destroy();
    vi.useRealTimers();
  });

  it('não responde a mensagens de OUTRA janela (só ao usuário local)', () => {
    vi.useFakeTimers();
    const engine = createChat({
      currentUserId: 'me',
      conversations: [
        {
          id: 'ai',
          kind: 'ai',
          participants: [
            { id: 'me', name: 'Eu' },
            { id: 'outro', name: 'Outro' },
            { id: 'bot', name: 'Bot' },
          ],
        },
      ],
    });
    const assistant = new DemoAssistant(engine, 'ai', 'bot', 'me');
    engine.execute({
      type: 'applyRemote',
      event: {
        type: 'message',
        message: {
          id: 'x',
          conversationId: 'ai',
          authorId: 'outro',
          text: 'oi',
          createdAt: '2026-08-10T10:00:00Z',
        },
      },
    });
    vi.advanceTimersByTime(30_000);
    expect(engine.query.messagesOf('ai')).toHaveLength(1); // sem resposta dupla
    assistant.destroy();
    vi.useRealTimers();
  });
});
