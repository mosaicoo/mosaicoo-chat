/**
 * Casamento de texto da busca — UM lugar só, usado pela busca de mensagens
 * e pelo filtro da lista de conversas:
 *
 * - **por partes**: `pro` acha "Proposta" (substring, não palavra inteira);
 * - **sem caixa**: `PROPOSTA` acha "proposta";
 * - **sem acento**: `duvida` acha "dúvida" e `dúvida` acha "duvida";
 * - **vários termos**: `galpao proposta` acha o texto que tem os DOIS, em
 *   qualquer ordem (E, não OU: filtrar é estreitar).
 *
 * Nada disso é indexação: é filtro sobre o que já está na memória. O
 * full-text do histórico antigo continua sendo do servidor (capability
 * `search`) — os dois se somam.
 */

/** Minúsculas + sem acento. `NFD` separa a letra do acento; a faixa
 *  U+0300–U+036F é o bloco dos diacríticos combinantes. */
export function normalizeForSearch(value: string): string {
  return value
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/** Termos da consulta, já normalizados (vazio = sem consulta). */
export function searchTerms(query: string): readonly string[] {
  return normalizeForSearch(query)
    .split(/\s+/)
    .filter((term) => term.length > 0);
}

/** Verdadeiro quando TODOS os termos aparecem no texto. */
export function matchesSearch(text: string | undefined | null, query: string): boolean {
  const terms = searchTerms(query);
  if (!terms.length) return false;
  const alvo = normalizeForSearch(text ?? '');
  return terms.every((term) => alvo.includes(term));
}

/** Pedaço de texto com a marca de "isto casou" (para destacar na tela). */
export interface MatchSegment {
  text: string;
  hit: boolean;
}

/**
 * Quebra o texto em pedaços casados/não casados, preservando o ORIGINAL
 * (com acento e caixa) — o destaque marca onde casou, não reescreve o que
 * a pessoa mandou.
 *
 * A normalização NÃO muda o comprimento: `toLocaleLowerCase` mais
 * `NFD`+remoção de diacríticos preservam 1 caractere base por posição para
 * o alfabeto latino, então os índices do texto normalizado valem no
 * original. Para escritas onde isso não vale (ligaduras que viram duas
 * letras), o pior caso é destacar um caractere a mais — nunca perder texto,
 * porque os pedaços são fatiados do original em sequência.
 */
export function highlightSegments(text: string, query: string): readonly MatchSegment[] {
  const terms = searchTerms(query);
  if (!terms.length || !text) return [{ text, hit: false }];

  const alvo = normalizeForSearch(text);
  // marca as posições casadas por QUALQUER termo e depois costura as
  // faixas: termos que se sobrepõem viram um destaque só
  const marcado = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    let from = 0;
    for (;;) {
      const at = alvo.indexOf(term, from);
      if (at < 0) break;
      for (let i = at; i < at + term.length && i < marcado.length; i++) marcado[i] = true;
      from = at + term.length;
    }
  }

  const segments: MatchSegment[] = [];
  let inicio = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || marcado[i] !== marcado[inicio]) {
      segments.push({ text: text.slice(inicio, i), hit: marcado[inicio] });
      inicio = i;
    }
  }
  return segments;
}
