import { describe, expect, it } from 'vitest';

import { highlightSegments, matchesSearch, normalizeForSearch } from './text-match';

/*
 * Busca tolerante: achar por PARTES, sem se importar com caixa nem acento.
 * Cada caso abaixo é uma dessas regras, escrita como teste.
 */
describe('casamento de texto da busca', () => {
  it('acha por PARTE da palavra', () => {
    expect(matchesSearch('Proposta #482 — Galpão Cajamar', 'pro')).toBe(true);
    expect(matchesSearch('Proposta', 'posta')).toBe(true); // no meio também
  });

  it('ignora maiúsculas e minúsculas', () => {
    expect(matchesSearch('Relatório do Financeiro', 'RELATÓRIO')).toBe(true);
    expect(matchesSearch('RELATÓRIO', 'relatório')).toBe(true);
  });

  /* Quem digita rápido não põe acento; quem escreveu pôs. Os dois lados
     são normalizados, então funciona nas DUAS direções. */
  it('ignora acento nos dois sentidos', () => {
    expect(matchesSearch('dúvida sobre o galpão', 'duvida')).toBe(true);
    expect(matchesSearch('duvida sobre o galpao', 'dúvida')).toBe(true);
    expect(matchesSearch('Cajamar não confirmou', 'nao')).toBe(true);
  });

  it('vários termos = E, em qualquer ordem', () => {
    const texto = 'a proposta do galpão travou no desconto';
    expect(matchesSearch(texto, 'galpao proposta')).toBe(true);
    expect(matchesSearch(texto, 'proposta inexistente')).toBe(false);
  });

  it('consulta vazia não casa com nada (senão a busca traria tudo)', () => {
    expect(matchesSearch('qualquer coisa', '   ')).toBe(false);
    expect(matchesSearch(undefined, 'a')).toBe(false);
  });

  it('normaliza caixa e acento', () => {
    expect(normalizeForSearch('Ação É Ótima')).toBe('acao e otima');
  });
});

describe('destaque do trecho que casou', () => {
  it('marca só o pedaço casado e PRESERVA o original', () => {
    const partes = highlightSegments('Proposta do galpão', 'pro');
    expect(partes.map((p) => p.text).join('')).toBe('Proposta do galpão');
    expect(partes.filter((p) => p.hit).map((p) => p.text)).toEqual(['Pro']);
  });

  /* Casou sem acento, mas a tela mostra o texto COMO FOI ESCRITO. */
  it('destaca a palavra acentuada quando a busca veio sem acento', () => {
    const partes = highlightSegments('o galpão está pronto', 'galpao');
    expect(partes.filter((p) => p.hit).map((p) => p.text)).toEqual(['galpão']);
  });

  it('costura termos que se sobrepõem num destaque só', () => {
    const partes = highlightSegments('relatorio', 'rela lato');
    expect(partes.filter((p) => p.hit).map((p) => p.text)).toEqual(['relato']);
  });

  it('sem consulta, devolve o texto inteiro sem marca', () => {
    expect(highlightSegments('nada a marcar', '')).toEqual([
      { text: 'nada a marcar', hit: false },
    ]);
  });
});
