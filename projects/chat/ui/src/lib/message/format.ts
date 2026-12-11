/**
 * Formatação de apresentação da UI — funções puras (testáveis sem DOM).
 * Locale vem do host; default 'pt-BR' (mercado primário do produto).
 */

/** Hora curta da mensagem (ex.: "17:35"), no fuso do usuário. */
export function formatMessageTime(iso: string, locale = 'pt-BR'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Iniciais para avatar sem imagem (ex.: "Rafael Moreira" → "RM"). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toLocaleUpperCase();
}
