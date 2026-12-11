/**
 * mosaicoo-chat — servidor de REFERÊNCIA para desenvolvimento e E2E.
 *
 * ⚠️ NÃO faz parte do pacote `@mosaicoo/chat` (vive fora de projects/ e
 * nunca entra no tarball) e NÃO é um back-end de produção: sem
 * autenticação e aceitando qualquer origem. Ele implementa o contrato
 * (docs/backend-contract.md) para que o caminho de produção seja
 * exercitado de verdade —
 *
 *     gateway → ChatTransport → delta → bindTransport → engine
 *
 * Uso:  node tools/dev-server/server.mjs [--reset] [--port 4750]
 */
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, resolve as resolveFrom } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';

import { openDatabase } from './db.mjs';
import { ASSISTANT_ID, seed } from './seed.mjs';
import { streamReply } from './assistant.mjs';
import { exportConversation, openSupportSession } from './support.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};

const PORT = Number(flag('port', process.env.MCH_DEV_PORT ?? 4750));
const DATA_DIR = process.env.MCH_DEV_DATA ?? join(HERE, '.data');
const DB_FILE = join(DATA_DIR, 'chat.db');
const UPLOAD_DIR = join(DATA_DIR, 'files');
const LLM = process.env.MCH_LLM ?? 'canned'; // 'canned' (E2E) | 'ollama'

if (args.includes('--reset')) rmSync(DATA_DIR, { recursive: true, force: true });
mkdirSync(UPLOAD_DIR, { recursive: true });

const db = openDatabase(DB_FILE);
if (seed(db)) console.log('[chat-dev] banco semeado');

// -- canal de tempo real (docs/backend-contract.md) -----------------------------------

const sockets = new Map(); // clientId → WebSocket

/** Empurra um TransportEvent; `exceptClient` evita o eco para quem originou. */
function broadcast(event, exceptClient) {
  const payload = JSON.stringify(event);
  for (const [clientId, socket] of sockets) {
    if (clientId === exceptClient) continue;
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

// -- HTTP ----------------------------------------------------------------

const json = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(body));
};

const readBody = (req) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  const client = req.headers['x-client-id'];

  // CORS liberado: é servidor de desenvolvimento, roda em localhost
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,x-client-id',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  try {
    // GET /files/:id — anexo salvo (a lib só consome a `url`)
    const file = /^\/files\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && file) {
      const stored = db.getAttachmentPath(decodeURIComponent(file[1]));
      if (!stored) return json(res, 404, { error: 'attachment-not-found' });
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
      return createReadStream(stored).pipe(res);
    }

    // SITE DE TERCEIRO: página estática que embute o widget por <script>.
    // Servida daqui só para a demo ter uma origem crível — em produção o site
    // é de quem embute e só aponta para a URL do bundle.
    if (req.method === 'GET' && (path === '/site' || path === '/site/')) {
      const page = join(HERE, 'site', 'index.html');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return createReadStream(page).pipe(res);
    }
    if (req.method === 'GET' && path === '/widget/mosaicoo-chat-widget.js') {
      const bundle = resolveFrom(HERE, '..', '..', 'dist', 'site-widget', 'main.js');
      if (!existsSync(bundle)) {
        return json(res, 404, {
          error: 'bundle-ausente — rode `npm run build:widget`',
        });
      }
      res.writeHead(200, {
        'Content-Type': 'text/javascript; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      return createReadStream(bundle).pipe(res);
    }

    if (!path.startsWith('/api/chat')) return json(res, 404, { error: 'not-found' });
    const route = path.slice('/api/chat'.length);

    // GET /conversations
    if (req.method === 'GET' && route === '/conversations') {
      return json(res, 200, db.listConversations());
    }

    // GET /conversations/:id/messages?before=&limit=
    const listMessages = /^\/conversations\/([^/]+)\/messages$/.exec(route);
    if (req.method === 'GET' && listMessages) {
      const before = url.searchParams.get('before') ?? undefined;
      const limit = url.searchParams.get('limit');
      return json(
        res,
        200,
        db.listMessages(decodeURIComponent(listMessages[1]), {
          ...(before ? { before } : {}),
          ...(limit ? { limit: Number(limit) } : {}),
        }),
      );
    }

    // POST /conversations/:id/messages
    if (req.method === 'POST' && listMessages) {
      const incoming = JSON.parse((await readBody(req)).toString('utf8'));
      const { message, created } = db.appendMessage(incoming);
      json(res, 200, message); // responde ANTES de propagar

      if (created) {
        broadcast({ type: 'message', message }, client);
        void maybeAnswer(message);
      }
      return;
    }

    // POST /conversations/:id/read — recibo de leitura (docs/backend-contract.md)
    const readRoute = /^\/conversations\/([^/]+)\/read$/.exec(route);
    if (req.method === 'POST' && readRoute) {
      const conversationId = decodeURIComponent(readRoute[1]);
      const { messageId, participantId } = JSON.parse((await readBody(req)).toString('utf8'));
      // Em produção QUEM leu vem do token. Aqui não há auth, então o
      // servidor deriva do `x-client-id` (`<usuario>-<aleatório>`) — atalho
      // de servidor de desenvolvimento, e só.
      const leitor = participantId ?? String(client ?? '').replace(/-[^-]*$/, '');
      if (!db.getMessage(messageId)) return json(res, 404, { error: 'message-not-found' });

      res.writeHead(204, { 'Access-Control-Allow-Origin': '*' });
      res.end();

      // é daqui que sai o ✓✓ do AUTOR: os outros clientes recebem `read`
      // e marcam as próprias mensagens até essa. Quem leu não precisa do
      // eco (o contador dele já zerou na sessão).
      return broadcast(
        {
          type: 'read',
          conversationId,
          participantId: leitor || 'desconhecido',
          messageId,
        },
        client,
      );
    }

    // GET /messages/search?q=&conversationId=
    if (req.method === 'GET' && route === '/messages/search') {
      const q = url.searchParams.get('q') ?? '';
      const conversationId = url.searchParams.get('conversationId') ?? undefined;
      return json(res, 200, q ? db.searchMessages(q, conversationId) : []);
    }

    // PATCH /messages/:id
    const patchMessage = /^\/messages\/([^/]+)$/.exec(route);
    if (req.method === 'PATCH' && patchMessage) {
      const incoming = JSON.parse((await readBody(req)).toString('utf8'));
      const message = db.patchMessage({ ...incoming, id: decodeURIComponent(patchMessage[1]) });
      if (!message) return json(res, 404, { error: 'message-not-found' });
      json(res, 200, message);
      return broadcast({ type: 'message-updated', message }, client);
    }

    // PUT /conversations/:id
    const putConversation = /^\/conversations\/([^/]+)$/.exec(route);
    if (req.method === 'PUT' && putConversation) {
      const incoming = JSON.parse((await readBody(req)).toString('utf8'));
      const conversation = db.saveConversation({
        ...incoming,
        id: decodeURIComponent(putConversation[1]),
      });
      return json(res, 200, conversation);
    }

    // POST /support/sessions — visitante externo abre atendimento
    if (req.method === 'POST' && route === '/support/sessions') {
      const body = (await readBody(req)).toString('utf8');
      const input = body ? JSON.parse(body) : {};
      const session = openSupportSession(db, input);
      json(res, 200, {
        visitorId: session.visitorId,
        conversation: session.conversation,
        resumed: session.resumed,
      });
      // a fila de atendimento vê a conversa nova na hora
      if (!session.resumed) {
        broadcast({ type: 'conversation', conversation: session.conversation });
      }
      return;
    }

    // GET /conversations/:id/export?format=json|md
    const exportRoute = /^\/conversations\/([^/]+)\/export$/.exec(route);
    if (req.method === 'GET' && exportRoute) {
      const file = exportConversation(
        db,
        decodeURIComponent(exportRoute[1]),
        url.searchParams.get('format') === 'md' ? 'md' : 'json',
      );
      if (!file) return json(res, 404, { error: 'conversation-not-found' });
      return json(res, 200, file);
    }

    // POST /attachments (multipart)
    if (req.method === 'POST' && route === '/attachments') {
      const part = parseSingleFile(await readBody(req), req.headers['content-type'] ?? '');
      if (!part) return json(res, 400, { error: 'multipart-invalido' });

      const id = randomUUID();
      const stored = join(UPLOAD_DIR, `${id}${extname(part.filename) || ''}`);
      writeFileSync(stored, part.data);
      const attachment = db.saveAttachment(
        {
          id,
          name: part.filename,
          mimeType: part.mimeType,
          sizeBytes: part.data.length,
          kind: kindOf(part.mimeType),
          url: `http://localhost:${PORT}/files/${id}`,
        },
        stored,
      );
      return json(res, 200, attachment);
    }

    return json(res, 404, { error: 'not-found' });
  } catch (error) {
    console.error('[chat-dev]', error);
    return json(res, 500, { error: String(error) });
  }
});

// -- IA: o gateway vive AQUI, não no browser ----------------------------

/**
 * Mensagem numa conversa `ai` dispara a resposta: `typing` → `message`
 * shell (texto vazio) → fatias `delta`. É o contrato de docs/backend-contract.md saindo
 * de um servidor de verdade — o cliente não sabe quem produziu o texto.
 */
async function maybeAnswer(userMessage) {
  const conversation = db
    .listConversations()
    .find((c) => c.id === userMessage.conversationId);
  if (conversation?.kind !== 'ai') return;
  if (userMessage.authorId === ASSISTANT_ID) return;

  broadcast({
    type: 'typing',
    conversationId: conversation.id,
    participantId: ASSISTANT_ID,
  });

  const history = db
    .listMessages(conversation.id, { limit: 12 })
    .messages.filter((m) => !m.deletedAt && m.text)
    .map((m) => ({
      role: m.authorId === ASSISTANT_ID ? 'assistant' : 'user',
      content: m.text,
    }));

  const shell = {
    id: `ai-${randomUUID()}`,
    conversationId: conversation.id,
    authorId: ASSISTANT_ID,
    text: '',
    createdAt: new Date().toISOString(),
    status: 'sent',
  };
  db.appendMessage(shell);
  broadcast({ type: 'message', message: shell });

  let accumulated = '';
  try {
    for await (const slice of streamReply(history, {
      provider: LLM,
      baseUrl: process.env.MCH_LLM_URL,
      model: process.env.MCH_LLM_MODEL,
    })) {
      accumulated += slice;
      db.patchMessage({ id: shell.id, text: accumulated });
      broadcast({
        type: 'delta',
        delta: {
          conversationId: conversation.id,
          messageId: shell.id,
          text: slice,
          done: false,
        },
      });
    }
  } catch (error) {
    accumulated += ` (assistente indisponível: ${error})`;
    db.patchMessage({ id: shell.id, text: accumulated });
    broadcast({
      type: 'delta',
      delta: {
        conversationId: conversation.id,
        messageId: shell.id,
        text: ` (assistente indisponível: ${error})`,
        done: false,
      },
    });
  }

  broadcast({
    type: 'delta',
    delta: { conversationId: conversation.id, messageId: shell.id, text: '', done: true },
  });
}

// -- multipart mínimo (um campo de arquivo) ------------------------------

function parseSingleFile(buffer, contentType) {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!boundary) return undefined;
  const marker = Buffer.from(`--${boundary[1] ?? boundary[2]}`);

  let cursor = buffer.indexOf(marker);
  while (cursor >= 0) {
    const headerStart = cursor + marker.length + 2; // pula CRLF
    const headerEnd = buffer.indexOf('\r\n\r\n', headerStart);
    if (headerEnd < 0) return undefined;

    const headers = buffer.subarray(headerStart, headerEnd).toString('utf8');
    const next = buffer.indexOf(marker, headerEnd);
    const data = buffer.subarray(headerEnd + 4, next - 2); // corta o CRLF final

    const filename = /filename="([^"]*)"/i.exec(headers);
    if (filename) {
      const mime = /content-type:\s*([^\r\n]+)/i.exec(headers);
      return {
        filename: filename[1] || 'arquivo',
        mimeType: mime?.[1].trim() ?? 'application/octet-stream',
        data,
      };
    }
    cursor = next;
  }
  return undefined;
}

const kindOf = (mimeType) =>
  mimeType.startsWith('image/')
    ? 'image'
    : mimeType.startsWith('audio/')
      ? 'audio'
      : mimeType.startsWith('video/')
        ? 'video'
        : 'file';

// -- WebSocket -----------------------------------------------------------

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (socket, req) => {
  const clientId =
    new URL(req.url, `http://localhost:${PORT}`).searchParams.get('client') ?? randomUUID();
  sockets.set(clientId, socket);

  socket.on('message', (raw) => {
    try {
      const event = JSON.parse(raw.toString());
      // o cliente só sinaliza digitação; a ESCRITA é do REST (docs/backend-contract.md)
      if (event.type === 'typing') {
        broadcast(
          {
            type: 'typing',
            conversationId: event.conversationId,
            participantId: event.participantId,
          },
          clientId,
        );
      }
    } catch {
      /* frame inválido: ignora */
    }
  });

  socket.on('close', () => sockets.delete(clientId));
});

server.listen(PORT, () => {
  console.log(`[chat-dev] REST  http://localhost:${PORT}/api/chat`);
  console.log(`[chat-dev] WS    ws://localhost:${PORT}/ws`);
  console.log(`[chat-dev] IA    provider=${LLM}`);
});

const shutdown = () => {
  server.close();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
