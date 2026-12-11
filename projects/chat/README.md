# @mosaicoo/chat

Conversation engine and Angular UI for team messaging: direct messages,
channels, customer support, AI conversations and threads anchored to business
entities.

- **Headless core** in plain TypeScript, with zero runtime dependencies.
- **Angular standalone components**, from a message bubble to a complete chat
  screen with a multi-conversation workspace.
- **Pluggable integrations**: persistence and real time are contracts your
  application implements. The library never opens a connection or stores data
  on its own.

## Installation

```bash
npm install @mosaicoo/chat
```

Peer dependencies: `@angular/core`, `@angular/common` and `@angular/cdk`
`>=22 <23`; `@angular/forms` is optional.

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

UI strings default to Brazilian Portuguese. For English:

```ts
import { MCH_LABELS_EN, provideChatLabels } from '@mosaicoo/chat/ui';

providers: [provideChatLabels(MCH_LABELS_EN)];
```

Components read `--mch-*` CSS custom properties. Import the default light and
dark theme, then override any token you need:

```css
@import '@mosaicoo/chat/styles/chat-tokens.css';
```

## Entry points

| Entry point | Contents |
|---|---|
| `@mosaicoo/chat` | re-exports `core` and `ui` |
| `@mosaicoo/chat/core` | headless engine, serializable model, commands, notification feed |
| `@mosaicoo/chat/ui` | Angular standalone components and UI helpers |
| `@mosaicoo/chat/adapters` | `ChatDataAdapter`, `ChatTransport`, binders and reference implementations |
| `@mosaicoo/chat/styles/chat-tokens.css` | default light and dark theme |

## Documentation

The integration guide, API reference and backend contract are in the
[repository](https://github.com/mosaicoo/mosaicoo-chat#documentation).

## License

[MIT](LICENSE). The interface icons are taken from or adapted from the
Feather (MIT) and Lucide (ISC) icon sets; see
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
