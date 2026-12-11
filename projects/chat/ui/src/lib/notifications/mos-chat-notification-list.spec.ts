import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import {
  ChatMessage,
  ChatNotification,
  Conversation,
  createChat,
  createNotificationFeed,
} from '@mosaicoo/chat/core';

import { MosChatNotificationList } from './mos-chat-notification-list';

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

const remote = (id: string, extra?: Partial<ChatMessage>): ChatMessage => ({
  id,
  conversationId: 'c1',
  authorId: 'ana',
  text: `mensagem ${id}`,
  createdAt: '2026-08-10T10:00:00Z',
  ...extra,
});

async function render() {
  TestBed.resetTestingModule();
  const engine = createChat({ currentUserId: 'me', conversations });
  const feed = createNotificationFeed(engine);
  await TestBed.configureTestingModule({
    imports: [MosChatNotificationList],
  }).compileComponents();
  const fixture = TestBed.createComponent(MosChatNotificationList);
  fixture.componentRef.setInput('feed', feed);
  fixture.detectChanges();
  const push = (message: ChatMessage) => {
    engine.execute({ type: 'applyRemote', event: { type: 'message', message } });
    fixture.detectChanges();
  };
  return { fixture, feed, engine, push, el: fixture.nativeElement as HTMLElement };
}

describe('MosChatNotificationList', () => {
  it('estado vazio e, ao chegar aviso, item com conversa/autor/prévia', async () => {
    const { el, push } = await render();
    expect(el.textContent).toContain('Nenhuma mensagem pendente.');

    push(remote('m1'));
    const item = el.querySelector('.mch-notif-item')!;
    expect(item.textContent).toContain('Financeiro');
    expect(item.textContent).toContain('Ana Prado');
    expect(item.textContent).toContain('mensagem m1');
  });

  it('menção ganha marca e a mais recente vem primeiro', async () => {
    const { el, push } = await render();
    push(remote('m1'));
    push(remote('m2', { mentions: ['me'], createdAt: '2026-08-10T11:00:00Z' }));

    const items = el.querySelectorAll('.mch-notif-item');
    expect(items).toHaveLength(2);
    expect(items[0].querySelector('.mch-notif-mention')).toBeTruthy();
    expect(items[1].querySelector('.mch-notif-mention')).toBeNull();
  });

  it('clicar emite (open) com o aviso e o dispensa da fila', async () => {
    const { fixture, el, feed, push } = await render();
    const opened = vi.fn();
    fixture.componentInstance.open.subscribe(opened);
    push(remote('m1'));

    el.querySelector<HTMLButtonElement>('.mch-notif-item')!.click();
    fixture.detectChanges();

    expect(opened).toHaveBeenCalledWith(
      expect.objectContaining<Partial<ChatNotification>>({ id: 'm1', conversationId: 'c1' }),
    );
    expect(feed.state.count).toBe(0);
    expect(el.querySelector('.mch-notif-item')).toBeNull();
  });

  it('"marcar todas como lidas" limpa a fila e emite (cleared)', async () => {
    const { fixture, el, feed, push } = await render();
    const cleared = vi.fn();
    fixture.componentInstance.cleared.subscribe(cleared);
    push(remote('m1'));
    push(remote('m2'));

    el.querySelector<HTMLButtonElement>('.mch-notif-clear')!.click();
    fixture.detectChanges();
    expect(feed.state.count).toBe(0);
    expect(cleared).toHaveBeenCalled();
    expect(el.querySelector('.mch-notif-clear')).toBeNull(); // some sem pendências
  });

  it('mensagem só com anexo mostra rótulo de anexo', async () => {
    const { el, push } = await render();
    push(
      remote('m1', {
        text: undefined,
        attachments: [{ id: 'a1', name: 'planta.png', mimeType: 'image/png', kind: 'image' }],
      }),
    );
    expect(el.querySelector('.mch-notif-preview')?.textContent).toContain('Anexo');
  });
});
