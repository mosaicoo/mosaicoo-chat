/**
 * Gateway de IA do servidor de referência.
 *
 * É AQUI que a resposta é produzida — não no browser. O cliente só recebe
 * o `message` shell e as fatias `delta` pelo canal (docs/backend-contract.md), que é
 * exatamente o contrato que a lib consome. Trocar de provedor muda só este
 * arquivo; o front não sabe quem respondeu.
 *
 * Provedores:
 *   - `canned` (default): determinístico, sem rede — é o que o E2E usa.
 *   - `ollama`: stream NDJSON do /api/chat (LLM local, sem chave).
 *
 * GPT/Claude/Gemini entram como mais um `case` aqui, com a chave lida do
 * ambiente do SERVIDOR (nunca do browser). Não foram implementados ainda
 * porque não há chave neste ambiente para validar — código de provedor que
 * eu não consigo exercitar não entra.
 */

const CANNED =
  'Recebi sua mensagem. Sou o assistente da central de conversas e ' +
  'estou respondendo pelo gateway do servidor: o texto sai daqui em ' +
  'fatias e a lib do chat apenas acumula os deltas do canal.';

/**
 * Gera as fatias da resposta. Assíncrono e incremental de propósito: é o
 * mesmo formato que um provedor real entrega.
 */
export async function* streamReply(history, options = {}) {
  const provider = options.provider ?? 'canned';
  if (provider === 'ollama') {
    yield* streamOllama(history, options);
    return;
  }
  // determinístico: 4 palavras por fatia, ritmo fixo
  const words = CANNED.split(' ');
  for (let i = 0; i < words.length; i += 4) {
    await sleep(options.chunkDelayMs ?? 60);
    yield `${words.slice(i, i + 4).join(' ')} `;
  }
}

async function* streamOllama(history, options) {
  const baseUrl = options.baseUrl ?? 'http://127.0.0.1:11434';
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: options.model ?? 'qwen2.5:3b',
      stream: true,
      messages: [
        { role: 'system', content: 'Você é o assistente da central de conversas Mosaicoo. Responda em português, de forma curta.' },
        ...history,
      ],
    }),
  });
  if (!response.ok || !response.body) {
    throw new Error(`ollama HTTP ${response.status}`);
  }

  // NDJSON: uma linha por fatia
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      const chunk = JSON.parse(line);
      const text = chunk.message?.content ?? '';
      if (text) yield text;
      if (chunk.done) return;
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
