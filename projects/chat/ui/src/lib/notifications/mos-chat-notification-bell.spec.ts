import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { createChat, createNotificationFeed } from '@mosaicoo/chat/core';

import { MosChatNotificationBell } from './mos-chat-notification-bell';

async function render() {
  TestBed.resetTestingModule();
  const engine = createChat({ currentUserId: 'me', conversations: [] });
  await TestBed.configureTestingModule({ imports: [MosChatNotificationBell] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatNotificationBell);
  fixture.componentRef.setInput('feed', createNotificationFeed(engine));
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('MosChatNotificationBell', () => {
  it('Escape closes the popover for keyboard users', async () => {
    const { fixture, el } = await render();
    el.querySelector<HTMLButtonElement>('.mch-bell')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.mch-bell-popover')).toBeTruthy();

    el.querySelector('.mch-bell')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    fixture.detectChanges();
    expect(el.querySelector('.mch-bell-popover')).toBeNull();
  });
});
