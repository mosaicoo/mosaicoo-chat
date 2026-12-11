# mosaicoo-chat

**@mosaicoo/chat** is a conversation engine and Angular UI for team messaging:
direct messages, channels, customer support, AI conversations and threads
anchored to business entities.

- A **headless core** in plain TypeScript with zero runtime dependencies.
- A set of **Angular standalone components**, from a single message bubble up
  to a complete chat screen with a multi-conversation workspace.
- **Pluggable integrations**: persistence and real time are contracts your
  application implements (`ChatDataAdapter`, `ChatTransport`). The library
  never opens a connection or stores data on its own.

[![CI](https://github.com/mosaicoo/mosaicoo-chat/actions/workflows/ci.yml/badge.svg)](https://github.com/mosaicoo/mosaicoo-chat/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@mosaicoo/chat.svg)](https://www.npmjs.com/package/@mosaicoo/chat)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Capabilities

- Conversations of five kinds: `dm`, `channel` (with an optional read-only
  `broadcast` mode), `support`, `ai` and `entity-thread`.
- Messages with replies, mentions, reactions, editing, forwarding, read
  receipts and delivery status. Deleting keeps an auditable tombstone.
- Optimistic updates with ordered persistence and automatic rollback.
- A multi-conversation workspace (resizable, reorderable panes) or a single
  conversation view; master-detail layout on narrow screens.
- Channel governance: owner/admin roles, participants, archiving, renaming,
  plus per-user pinning and muting.
- Attachments, image viewer, voice recording, and optional audio
  transcription and conversation summaries provided by your backend.
- Local fuzzy search over loaded history, extended by your server-side index.
- A notification feed for your app's top bar and opt-in desktop notifications.
- An embeddable support widget, including a script-tag bundle for non-Angular
  sites.
- Light and dark themes through CSS custom properties; UI strings in English
  and Brazilian Portuguese, overridable through dependency injection.

## Installation

```bash
npm install @mosaicoo/chat
```

Peer dependencies: `@angular/core`, `@angular/common` and `@angular/cdk`
`>=22 <23` (`@angular/forms` is optional).

## Quick start

```ts
import { createChat } from '@mosaicoo/chat/core';
import { MemoryChatAdapter, bindAdapter } from '@mosaicoo/chat/adapters';

const engine = createChat({ currentUserId: 'u-ana', conversations, messages });
bindAdapter(engine, new MemoryChatAdapter({ conversations, messages }));
```

```html
<mos-chat-screen [engine]="engine" [listUsers]="searchUsers" />
```

`MosChatScreen` renders the action bar, the conversation list and the
conversation area. `listUsers` is the only input the screen needs from you to
create conversations: a function that searches the users your application
knows about. See the [integration guide](docs/integration-guide.md).

To show the UI in English and use the bundled theme:

```ts
import { MCH_LABELS_EN, provideChatLabels } from '@mosaicoo/chat/ui';

providers: [provideChatLabels(MCH_LABELS_EN)];
```

```css
@import '@mosaicoo/chat/styles/chat-tokens.css';
```

## Package entry points

| Entry point | Contents |
|---|---|
| `@mosaicoo/chat` | re-exports `core` and `ui` |
| `@mosaicoo/chat/core` | headless engine, serializable model, commands, notification feed |
| `@mosaicoo/chat/ui` | Angular standalone components and UI helpers |
| `@mosaicoo/chat/adapters` | `ChatDataAdapter`, `ChatTransport`, binders and reference implementations |
| `@mosaicoo/chat/styles/chat-tokens.css` | default light and dark theme |

## Documentation

- [Integration guide](docs/integration-guide.md) — wiring the engine, the
  components, capabilities and features.
- [API reference](docs/api-reference.md) — every public export.
- [Backend contract](docs/backend-contract.md) — REST and real-time contract
  expected from your server.
- [Architecture](docs/architecture.md) — model, optimistic flow, permissions,
  theming and known limitations.
- [Development](docs/development.md) — local setup, tests and the reference
  server.
- [Releasing and versioning](docs/releasing.md)

## Requirements and compatibility

| | Supported |
|---|---|
| Angular | 22 (`>=22 <23`) |
| Node.js (development) | `^22.22.3` or `^24.15.0` (CI uses Node 24) |
| TypeScript | `~6.0` |
| Browsers | browsers supported by Angular 22; voice recording needs `MediaRecorder` and a secure context |

Applications on Angular 21 can use the `0.21.x` line, which remains available
on npm and is not maintained in this repository.

## Local development

```bash
npm ci
npm start             # playground at http://localhost:4200
npm run build         # build the library into dist/chat
npm test              # library unit tests (includes the public API guard)
npm run e2e           # end-to-end tests (Playwright)
```

See [docs/development.md](docs/development.md) for the full list of scripts.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and
the [Code of Conduct](CODE_OF_CONDUCT.md) before opening an issue or a pull
request.

## Security

Do not report security issues in public issues. Follow the process in
[SECURITY.md](SECURITY.md).

## Project status

The project is in active development under the `0.x` series: minor releases
may contain breaking changes, which are always listed in the
[changelog](CHANGELOG.md). See the [versioning policy](docs/releasing.md).

## License

[MIT](LICENSE). The interface icons are taken from or adapted from the
Feather (MIT) and Lucide (ISC) icon sets; the required notices are in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
