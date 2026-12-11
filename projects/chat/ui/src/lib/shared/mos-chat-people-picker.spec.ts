import { describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { MosChatPeoplePicker } from './mos-chat-people-picker';

describe('MosChatPeoplePicker', () => {
  it('Escape closes the dialog for keyboard users', async () => {
    await TestBed.configureTestingModule({ imports: [MosChatPeoplePicker] }).compileComponents();
    const fixture = TestBed.createComponent(MosChatPeoplePicker);
    fixture.componentRef.setInput('listUsers', async () => []);
    fixture.componentRef.setInput('mode', 'add');
    fixture.detectChanges();
    const closed = vi.fn();
    fixture.componentInstance.closed.subscribe(closed);

    (fixture.nativeElement as HTMLElement)
      .querySelector('[role="dialog"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(closed).toHaveBeenCalledTimes(1);
  });
});
