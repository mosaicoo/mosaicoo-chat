import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { ChatMessage } from '@mosaicoo/chat/core';

import { MosChatMessage } from './mos-chat-message';
import { MCH_LABELS_EN, provideChatLabels } from '../shared/labels';

const base: ChatMessage = {
  id: 'm1',
  conversationId: 'c1',
  authorId: 'ana',
  text: 'olá',
  createdAt: '2026-08-09T12:00:00Z',
};

async function render(inputs: Record<string, unknown>) {
  TestBed.resetTestingModule(); // permite múltiplos renders no mesmo `it`
  await TestBed.configureTestingModule({ imports: [MosChatMessage] }).compileComponents();
  const fixture = TestBed.createComponent(MosChatMessage);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('MosChatMessage', () => {
  it('renderiza autor, texto e hora', async () => {
    const el = await render({
      message: base,
      author: { id: 'ana', name: 'Ana' },
    });
    expect(el.textContent).toContain('Ana');
    expect(el.textContent).toContain('olá');
    expect(el.querySelector('time')).toBeTruthy();
  });

  it('citação aparece com autor e texto; reações agregadas com contagem', async () => {
    const el = await render({
      message: {
        ...base,
        replyToId: 'm0',
        reactions: [{ emoji: '👍', participantIds: ['a', 'b'] }],
      },
      quoted: { author: 'Beatriz', text: 'pergunta original' },
    });
    expect(el.querySelector('.mch-quote')?.textContent).toContain('Beatriz');
    expect(el.querySelector('.mch-quote')?.textContent).toContain('pergunta original');
    expect(el.querySelector('.mch-reaction')?.textContent).toContain('👍 2');
  });

  it('apagada vira tombstone: sem texto, sem reações', async () => {
    const el = await render({
      message: {
        ...base,
        deletedAt: '2026-08-09T13:00:00Z',
        reactions: [{ emoji: '👍', participantIds: ['a'] }],
      },
    });
    expect(el.textContent).toContain('Mensagem apagada');
    expect(el.querySelector('.mch-text')).toBeNull();
    expect(el.querySelector('.mch-reaction')).toBeNull();
  });

  it('anexos: imagem/áudio inline com url; demais como link 📎', async () => {
    const el = await render({
      message: {
        ...base,
        attachments: [
          { id: 'a1', name: 'foto.png', mimeType: 'image/png', kind: 'image', url: 'blob:x' },
          { id: 'a2', name: 'voz.webm', mimeType: 'audio/webm', kind: 'audio', url: 'blob:y' },
          { id: 'a3', name: 'contrato.pdf', mimeType: 'application/pdf', kind: 'file' },
        ],
      },
    });
    expect(el.querySelector('img.mch-att-image')?.getAttribute('src')).toBe('blob:x');
    expect(el.querySelector('audio.mch-att-audio')).toBeTruthy();
    expect(el.querySelector('a.mch-att-file')?.textContent).toContain('contrato.pdf');
  });

  it('encaminhada exibe a marca; menções destacam @Nome resolvido', async () => {
    const el = await render({
      message: { ...base, forwarded: true, text: 'olha isso @Ana Prado, urgente', mentions: ['x'] },
      mentionNames: ['Ana Prado'],
    });
    expect(el.querySelector('.mch-forwarded')?.textContent).toContain('Encaminhada');
    expect(el.querySelector('.mch-mention')?.textContent).toBe('@Ana Prado');
    expect(el.querySelector('.mch-text')?.textContent).toBe('olha isso @Ana Prado, urgente');
  });

  it('i18n (F8): provideChatLabels troca o idioma da UI; parcial sobrepõe o pt-BR', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [MosChatMessage],
      providers: [provideChatLabels(MCH_LABELS_EN)],
    }).compileComponents();
    const fixture = TestBed.createComponent(MosChatMessage);
    fixture.componentRef.setInput('message', { ...base, deletedAt: '2026-08-10T12:00:00Z' });
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Message deleted');

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [MosChatMessage],
      providers: [provideChatLabels({ edited: 'alterada' })], // parcial sobre pt-BR
    }).compileComponents();
    const partial = TestBed.createComponent(MosChatMessage);
    partial.componentRef.setInput('message', { ...base, editedAt: '2026-08-10T12:00:00Z' });
    partial.detectChanges();
    const el = partial.nativeElement as HTMLElement;
    expect(el.querySelector('.mch-edited')?.textContent).toBe('alterada');
  });

  it('recibos da própria mensagem: ✓ enviada, ✓✓ lida, nada em sending', async () => {
    expect(
      (await render({ message: { ...base, status: 'sent' }, own: true })).querySelector(
        '.mch-ticks',
      )?.textContent,
    ).toBe('✓');
    expect(
      (await render({ message: { ...base, status: 'read' }, own: true })).querySelector(
        '.mch-ticks',
      )?.textContent,
    ).toBe('✓✓');
    expect(
      (await render({ message: { ...base, status: 'sending' }, own: true })).querySelector(
        '.mch-ticks',
      ),
    ).toBeNull();
  });
});
