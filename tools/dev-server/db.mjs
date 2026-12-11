/**
 * Persistência do servidor de REFERÊNCIA (SQLite embutido do Node).
 *
 * NÃO faz parte do pacote publicado nem é um back-end de produção: o
 * objetivo é exercitar o contrato (docs/backend-contract.md) de ponta a
 * ponta, sem mock.
 *
 * Guarda o `ChatMessage`/`Conversation` como JSON (o contrato é a verdade;
 * o banco se adapta a ele, nunca o contrário) e mantém colunas soltas só
 * para o que precisa de índice: conversa, data e texto.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDatabase(file) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    -- SIMPLIFICAÇÃO ASSUMIDA: a conversa inteira vira um JSON só, então
    -- 'pinned' e 'muted' ficam GLOBAIS aqui. Num back-end real eles são
    -- POR USUÁRIO (docs/backend-contract.md): silenciar para mim não pode silenciar para
    -- todo mundo. Este servidor é de referência do protocolo, e com duas
    -- identidades na demo a diferença não aparece — mas está declarada.
    CREATE TABLE IF NOT EXISTS conversations (
      id   TEXT PRIMARY KEY,
      json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id              TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      created_at      TEXT NOT NULL,
      text            TEXT,
      json            TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages (conversation_id, created_at);
    CREATE TABLE IF NOT EXISTS attachments (
      id   TEXT PRIMARY KEY,
      json TEXT NOT NULL,
      path TEXT NOT NULL
    );
  `);
  return new ChatDb(db);
}

class ChatDb {
  constructor(db) {
    this.db = db;
  }

  // -- conversas --------------------------------------------------------

  /** Conversas com `lastMessage` derivado (o cliente ordena por atividade). */
  listConversations() {
    const rows = this.db.prepare('SELECT json FROM conversations').all();
    return rows.map((row) => {
      const conversation = JSON.parse(row.json);
      const last = this.db
        .prepare(
          'SELECT json FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1',
        )
        .get(conversation.id);
      return last ? { ...conversation, lastMessage: JSON.parse(last.json) } : conversation;
    });
  }

  saveConversation(conversation) {
    this.db
      .prepare('INSERT INTO conversations (id, json) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json')
      .run(conversation.id, JSON.stringify(conversation));
    return conversation;
  }

  // -- mensagens --------------------------------------------------------

  /** Página do MAIS RECENTE para trás; devolve em ordem cronológica. */
  listMessages(conversationId, { before, limit = 30 } = {}) {
    const cursor = before
      ? this.db.prepare('SELECT created_at FROM messages WHERE id = ?').get(before)
      : undefined;
    const where = cursor
      ? 'conversation_id = ? AND created_at < ?'
      : 'conversation_id = ?';
    const params = cursor ? [conversationId, cursor.created_at] : [conversationId];

    const rows = this.db
      .prepare(`SELECT json FROM messages WHERE ${where} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, limit + 1); // +1 = sonda de "tem mais"

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit).map((row) => JSON.parse(row.json));
    return { messages: page.reverse(), hasMore };
  }

  getMessage(id) {
    const row = this.db.prepare('SELECT json FROM messages WHERE id = ?').get(id);
    return row ? JSON.parse(row.json) : undefined;
  }

  /**
   * IDEMPOTENTE por id (docs/backend-contract.md): o cliente gera o id no fluxo otimista,
   * reenvio do mesmo id devolve a canônica em vez de duplicar.
   */
  appendMessage(message) {
    const existing = this.getMessage(message.id);
    if (existing) return { message: existing, created: false };

    const canonical = { ...message, status: 'sent' };
    this.db
      .prepare(
        'INSERT INTO messages (id, conversation_id, created_at, text, json) VALUES (?, ?, ?, ?, ?)',
      )
      .run(
        canonical.id,
        canonical.conversationId,
        canonical.createdAt,
        canonical.text ?? '',
        JSON.stringify(canonical),
      );
    return { message: canonical, created: true };
  }

  /** Edição/reação/tombstone. Apagar é `deletedAt` — nunca DELETE físico. */
  patchMessage(message) {
    const existing = this.getMessage(message.id);
    if (!existing) return undefined;
    const canonical = { ...existing, ...message };
    this.db
      .prepare('UPDATE messages SET text = ?, json = ? WHERE id = ?')
      .run(canonical.text ?? '', JSON.stringify(canonical), canonical.id);
    return canonical;
  }

  /**
   * Busca por substring (LIKE).
   *
   * O SQLite embutido do Node NÃO traz o módulo FTS5, então aqui é busca
   * léxica simples — suficiente para provar o contrato: quem decide se o
   * índice é léxico, full-text ou vetorial é o back-end, e a UI não muda
   * (docs/backend-contract.md). Em produção isso vira `$text` no Mongo ou tsvector no
   * Postgres.
   */
  searchMessages(query, conversationId) {
    const like = `%${query.replace(/[%_]/g, (c) => `\\${c}`)}%`;
    const where = conversationId
      ? "text LIKE ? ESCAPE '\\' AND conversation_id = ?"
      : "text LIKE ? ESCAPE '\\'";
    const params = conversationId ? [like, conversationId] : [like];
    return this.db
      .prepare(`SELECT json FROM messages WHERE ${where} ORDER BY created_at DESC LIMIT 50`)
      .all(...params)
      .map((row) => JSON.parse(row.json));
  }

  // -- anexos -----------------------------------------------------------

  saveAttachment(attachment, path) {
    this.db
      .prepare('INSERT INTO attachments (id, json, path) VALUES (?, ?, ?)')
      .run(attachment.id, JSON.stringify(attachment), path);
    return attachment;
  }

  getAttachmentPath(id) {
    const row = this.db.prepare('SELECT path FROM attachments WHERE id = ?').get(id);
    return row?.path;
  }

  /** Histórico COMPLETO (sem paginação) — base da exportação (docs/backend-contract.md). */
  allMessages(conversationId) {
    return this.db
      .prepare('SELECT json FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(conversationId)
      .map((row) => JSON.parse(row.json));
  }

  getConversation(id) {
    const row = this.db.prepare('SELECT json FROM conversations WHERE id = ?').get(id);
    return row ? JSON.parse(row.json) : undefined;
  }

  isEmpty() {
    return this.db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n === 0;
  }

  close() {
    this.db.close();
  }
}
