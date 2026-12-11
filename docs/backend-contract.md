# Backend contract

The library never talks to a server directly. Everything goes through two
contracts from `@mosaicoo/chat/adapters`: **`ChatDataAdapter`** (request and
response) and **`ChatTransport`** (real time). This document describes what a
server should expose so that the reference implementations,
`RestChatAdapter` and `WsChatTransport`, work against it. A backend with a
different API writes its own adapter and transport instead.

## 1. Principles

- **Multi-tenancy belongs to the host.** Requests arrive already in context
  (user and tenant from the authentication of your application). No tenant
  identifier travels through the library's contract.
- **Idempotency by id.** The client generates message ids (optimistic flow).
  The server accepts the proposed id or returns the canonical version;
  resending the same id must not create a duplicate.
- **Deleting is a tombstone.** `deletedAt` is set and the record stays. The
  contract has no physical delete.
- **Dates** are ISO 8601 strings (`createdAt`, `editedAt`, `deletedAt`).
- **The server is the authority on permissions.** The engine applies
  structural rules (owners and admins manage channels, broadcast channels
  refuse messages from non-admins, archived conversations refuse changes) and
  the host may add a veto through `ChatHostContext.can`, but those checks run
  in the browser. Every rule must be enforced again on each write endpoint.

### Request context

`RestChatAdapter` sends JSON and adds the headers returned by its `headers`
option to every request — typically the authorization header of your
application. Identity and tenant come from there, never from the body or the
URL. The adapter does not retry: refreshing a session on `401` is the job of
your application or of the `fetchImpl` you provide.

### Errors

Errors are `4xx`/`5xx` responses with a body `{ "error": string }`. The
binder rolls back optimistic changes on any rejection. The `error` text is
shown to the user (`ChatApiError.reason`), so write it for a person to read.

## 2. REST endpoints

All paths are relative to the adapter's `baseUrl` (for example `/api/chat`).

| Adapter method | Endpoint | Notes |
|---|---|---|
| `load()` | `GET /conversations` | conversations visible to the user, with `lastMessage` and `unreadCount` |
| `loadMessages(id, { before, limit })` | `GET /conversations/{id}/messages?before=&limit=` | pages from the newest backwards; `before` is a message id cursor; response `{ messages, hasMore }` in chronological order |
| `append(message)` | `POST /conversations/{id}/messages` | body is a `ChatMessage`; returns the canonical message (status `sent` or later) |
| `patch(message)` | `PATCH /messages/{id}` | edits, reactions, tombstones and status; returns the canonical message |
| `saveConversation(conversation)` | `PUT /conversations/{id}` | creation, archiving, title, participants and roles, plus the personal `pinned` and `muted` flags |
| `search(q, { conversationId })` | `GET /messages/search?q=&conversationId=` | optional (`searchEnabled`): full-text or semantic index over message history |
| `uploadAttachment(file)` | `POST /attachments` (multipart, field `file`) | optional (`uploadEnabled`): stores the file and returns a `ChatAttachment` with `url` |
| `markRead(id, messageId)` | `POST /conversations/{id}/read` | optional (`markReadEnabled`): read receipt (section 2.2) |
| `exportConversation(id, format)` | `GET /conversations/{id}/export?format=json\|md` | optional (`exportEnabled`): complete history including tombstones; returns `{ filename, mimeType, content }` |

Audio transcription is not part of `ChatDataAdapter`: the UI receives a
`transcribeAudio(attachment) => Promise<string>` function. A suggested
endpoint is `POST /attachments/{id}/transcribe` returning plain text.

### 2.1 Per-user fields

`pinned` and `muted` arrive inside `Conversation` because the UI reads them
there, but they belong to the **user**, not the conversation. Store them in
the user–conversation relation (where the read cursor also lives) and project
them in `GET /conversations` for the current user. Storing them on the
conversation would pin or mute it for everyone.

`muted` suppresses alerts, not facts: unread counts stay, and a mention still
notifies. Push or e-mail notifications sent by your backend should follow the
same rule.

### 2.2 Read receipts

```
POST /conversations/{id}/read
{ "messageId": "m42" }        → 204 (or 200; the body is ignored)
```

`messageId` is the last loaded message when the user read the conversation;
the reader comes from the authentication. The server resets that user's
`unreadCount` and emits the `read` event (section 3) to the other
participants, which turns their messages into "read".

Client guarantees: at most one receipt per newly read message; a rejected
receipt is retried on the next read instead of being rolled back; a receipt
is not echoed back to its author.

Without this endpoint, unread counts reset only for the current session.

### 2.3 Limits

The UI validates two limits before sending, both configurable on the
components:

| Limit | Default | Input |
|---|---|---|
| attachment size | 25 × 1024 × 1024 bytes | `maxAttachmentBytes` |
| message text | 8192 characters | `maxTextChars` |

Text is measured in UTF-16 code units (`String.length`) after trimming,
which matches `string.Length` in .NET and similar APIs. Align these values
with your server and define your own page-size and rate limits. `meta` is
opaque to the library and is not validated by it.

## 3. Real time — `ChatTransport`

`WsChatTransport` exchanges `TransportEvent` objects as JSON frames over a
WebSocket. A channel with a different framing (socket.io, SignalR, a custom
envelope) only needs its own `ChatTransport` implementation.

The server pushes these events:

| Event | Payload | When |
|---|---|---|
| `message` | `{ message }` | a new message from any participant |
| `message-updated` | `{ message }` | edit, reaction, tombstone or status change |
| `read` | `{ conversationId, participantId, messageId }` | a participant read up to a message |
| `presence` | `{ participantId, presence }` | presence change (`online`, `away`, `offline`) |
| `typing` | `{ conversationId, participantId }` | someone is typing; re-emit every few seconds, the client expires it |
| `conversation` | `{ conversation }` | a conversation was created or changed by someone else |
| `delta` | `{ delta: { conversationId, messageId, text, done } }` | streamed text after an empty `message` shell (AI answers) |

Events are idempotent by id. Events caused by the same user in another tab
or device are applied normally, which keeps sessions in sync.

The client sends typing signals through `sendTyping`, and messages through
`send` when the transport implements it. `WsChatTransport` does not implement
`send`: with it, messages are written only through the REST endpoints.

## 4. Attachments

The model never contains file contents: `ChatAttachment` holds metadata and a
`url`. Attachments are uploaded before the message that references them.
Storage is your decision; signed, short-lived URLs work as long as they are
valid when rendered. To let users download images from the viewer, the file
server must allow CORS from the application origin.

## 5. Conversations anchored to entities

A host can open a conversation from a record of another module
(`kind: 'entity-thread'` with `entityRef`). Clients may derive the id from the
entity (for example `th-{product}-{entityId}`), which is idempotent because
`append` and `saveConversation` are idempotent by id. A dedicated endpoint
lets the server decide participants and visibility:

```
POST /conversations/by-entity
{ "product": "crm", "entityId": "deal-482", "label": "Deal 482" }
→ Conversation   // created the first time, returned afterwards
```

## 6. Support sessions

Website visitors have no account. The server creates their identity and the
support conversation:

```
POST /support/sessions
{ "name": "Website visitor", "subject": "Spring campaign", "visitorId": null }
→ { "visitorId": "visitor-3dea2327", "conversation": { "kind": "support", ... }, "resumed": false }
```

The widget stores `visitorId` locally and sends it again to resume the same
conversation (`resumed: true`). A production server should restrict allowed
origins, rate-limit session creation and expire visitor ids.

## 7. Reference server

`tools/dev-server` is an executable implementation of this contract for
development and end-to-end tests. It is not part of the published package
and is not meant for production: it has no authentication, accepts any
origin, and identifies each browser tab by an `x-client-id` header (`?client=`
on the WebSocket) only to avoid echoing events back to their origin.

```bash
npm run dev:server          # http://localhost:4750
npm run dev:server:reset    # reset the database and seed again
```

It uses `node:sqlite` and `ws`. Environment variables: `MCH_DEV_PORT`
(default `4750`), `MCH_DEV_DATA` (data directory), `MCH_LLM` (`canned` or
`ollama`), `MCH_LLM_URL` and `MCH_LLM_MODEL`. Search is a simple `LIKE` query. It implements
the REST endpoints above (including export and multipart upload, with files
stored on disk), the `message`, `message-updated`, `typing`, `delta`,
`conversation` and `read` events, support sessions, a demo page at `/site`
and the widget bundle at `/widget/`. An AI gateway in
`tools/dev-server/assistant.mjs` streams answers from a deterministic
provider (used by tests) or from a local Ollama instance. Presence and
signed URLs are not implemented.

Open the playground with `?backend=1` (or `?backend=http://host:port`) to use
it; `e2e/backend.spec.ts` covers this path.
