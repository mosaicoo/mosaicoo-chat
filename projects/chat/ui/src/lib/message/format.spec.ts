import { describe, expect, it } from 'vitest';

import { formatMessageTime, initials } from './format';

describe('format (ui)', () => {
  it('formatMessageTime devolve hora:minuto no locale pedido', () => {
    // meio-dia UTC evita virar o dia em qualquer fuso de CI
    const out = formatMessageTime('2026-08-09T12:05:00Z', 'pt-BR');
    expect(out).toMatch(/^\d{2}:\d{2}$/);
  });

  it('formatMessageTime com ISO inválido devolve vazio, não "Invalid Date"', () => {
    expect(formatMessageTime('não-é-data')).toBe('');
  });

  it('initials pega primeira e última palavra', () => {
    expect(initials('Rafael Moreira')).toBe('RM');
    expect(initials('Beatriz da Silva Prado')).toBe('BP');
    expect(initials('Beatriz')).toBe('B');
    expect(initials('   ')).toBe('');
  });
});
