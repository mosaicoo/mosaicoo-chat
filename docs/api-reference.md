# API reference

This reference lists the public API of `@mosaicoo/chat`. Anything not listed
here is internal and may change without notice. The set of runtime exports
of each entry point is frozen by `projects/chat/src/api-surface.spec.ts`.

## `@mosaicoo/chat/core`

Plain TypeScript, no runtime dependencies.

### `createChat(options): ChatEngine`

| Option | Type | Description |
|---|---|---|
| `currentUserId` | `string` | the user who issues commands in this session (required) |
| `conversations` | `Conversation[]` | initial conversations |
| `messages` | `ChatMessage[]` | initial messages, grouped by `conversationId` |
| `readOnly` | `boolean` | refuses every write command with `read-only` |
| `host` | `ChatHostContext` | optional host veto (see below) |
| `maxPinned` | `number` | maximum pinned conversations (default `3`) |
| `now` | `() => string` | clock used for timestamps (ISO 8601) |
| `newId` | `() => string` | id generator for messages created by the session |

### `ChatEngine`

| Member | Description |
|---|---|
| `state: ChatState` | immutable snapshot: `currentUserId`, `conversations`, `messages` (by conversation id), `readOnly` |
| `query.conversation(id)` | a conversation or `undefined` |
| `query.messagesOf(conversationId)` | messages of a conversation, oldest first |
| `query.unreadTotal()` | sum of `unreadCount` |
| `subscribe(listener)` | called on every state change; returns an unsubscribe function |
| `on(event, handler)` | subscribes to an engine event; returns an unsubscribe function |
| `execute(command): CommandResult` | runs a command; `{ ok, error?, messageId? }` |
| `destroy()` | releases listeners and state |

Snapshots are shallowly frozen (the snapshot, lists, messages and participant
arrays). Nested objects such as `attachments`, `reactions`, `meta` and
`entityRef` are not frozen and must not be mutated.

### Commands

| Command `type` | Fields | Notes |
|---|---|---|
| `send` | `conversationId`, `text?`, `attachments?`, `replyToId?`, `mentions?`, `forwarded?`, `id?`, `createdAt?` | creates a message with status `sending`; `messageId` in the result |
| `resend` | `conversationId`, `messageId` | only for `failed` messages |
| `edit` | `conversationId`, `messageId`, `text` | author only |
| `delete` | `conversationId`, `messageId` | author only; sets `deletedAt` (tombstone) |
| `react` | `conversationId`, `messageId`, `emoji` | toggles the current user's reaction |
| `markRead` | `conversationId` | resets the unread count |
| `markFailed` | `conversationId`, `messageId`, `reason?` | marks a message as `failed` |
| `revert` | `conversationId`, `message`, `reason?` | restores a previous message version |
| `ingest` | `conversationId`, `messages`, `position?: 'older' \| 'newer'` | loads messages without persistence |
| `upsertConversation` | `conversation` | inserts or replaces a conversation without persistence |
| `applyRemote` | `event: RemoteChatEvent` | applies a real-time event (`message`, `message-updated`, `read`, `presence`, `typing`) |
| `createConversation` | `conversation` | the creator must be a participant; a creator without a role becomes `owner` |
| `archiveConversation` | `conversationId`, `archived` | owner/admin |
| `renameConversation` | `conversationId`, `title` | owner/admin |
| `pinConversation` | `conversationId`, `pinned` | personal; limited by `maxPinned` |
| `muteConversation` | `conversationId`, `muted` | personal |
| `addParticipant` | `conversationId`, `participant` | owner/admin |
| `removeParticipant` | `conversationId`, `participantId` | owner/admin remove others; anyone removes themselves, except the owner |
| `setParticipantRole` | `conversationId`, `participantId`, `role` | owner only; granting `owner` transfers ownership |
| `revertConversation` | `conversationId`, `conversation?`, `reason?` | restores a conversation, or removes it when `conversation` is omitted |

Error codes returned in `CommandResult.error`: `archived`, `canceled`,
`cannot-change-own-role`, `cannot-remove-owner`, `conversation-not-found`,
`creator-not-participant`, `deleted`, `duplicate-id`,
`duplicate-participant`, `empty-message`, `empty-title`,
`forbidden-by-host`, `message-not-found`, `not-allowed`, `not-author`,
`not-failed`, `not-supported`, `owner-cannot-leave`, `owner-only`,
`participant-not-found`, `pin-limit`, `read-only`.

### Engine events

| Event | Payload |
|---|---|
| `before:send` | `CancelableEvent<ChatMessage>` |
| `after:send` | `ChatMessage` |
| `before:edit` | `CancelableEvent<{ previous, next }>` |
| `after:edit` | `{ previous, next }` |
| `before:delete` | `CancelableEvent<ChatMessage>` |
| `after:delete` | `{ previous, next }` |
| `after:react` | `{ previous, next }` |
| `after:read` | `{ conversationId }` |
| `after:remote` | `RemoteChatEvent` |
| `after:conversation` | `ConversationChange` |
| `persist:error` | `{ message?, conversation?, reason? }` |

`before:*` handlers may call `event.cancel(reason)`; the command then fails
with that reason, or with `canceled` when no reason is given.

### `ChatHostContext`

```ts
interface ChatHostContext {
  can?(action: ChatAction, context: { conversation?: Conversation; message?: ChatMessage }): boolean;
  locale?: string;
}
```

`can` runs after the engine's own rules and can only restrict: returning
`false` fails the command with `forbidden-by-host`. `ChatAction` is one of
`send`, `edit`, `delete`, `react`, `create-conversation`,
`archive-conversation`, `rename-conversation`, `pin-conversation`,
`mute-conversation`, `manage-participants`.

### Model

| Type | Fields |
|---|---|
| `Conversation` | `id`, `kind`, `title?`, `participants`, `entityRef?`, `unreadCount?`, `lastMessage?`, `createdAt?`, `archived?`, `pinned?`, `broadcast?`, `muted?`, `meta?` |
| `ConversationKind` | `'dm' \| 'channel' \| 'support' \| 'ai' \| 'entity-thread'` |
| `ChatParticipant` | `id`, `name`, `avatarUrl?`, `role?`, `presence?` |
| `ParticipantRole` | `'owner' \| 'admin' \| 'member' \| 'guest'` |
| `PresenceState` | `'online' \| 'away' \| 'offline'` |
| `ChatMessage` | `id`, `conversationId`, `authorId`, `text?`, `attachments?`, `replyToId?`, `mentions?`, `forwarded?`, `reactions?`, `status?`, `createdAt`, `editedAt?`, `deletedAt?`, `meta?` |
| `MessageStatus` | `'sending' \| 'sent' \| 'delivered' \| 'read' \| 'failed'` |
| `ChatAttachment` | `id`, `name`, `mimeType`, `kind?`, `sizeBytes?`, `url?` |
| `AttachmentKind` | `'image' \| 'audio' \| 'video' \| 'file'` |
| `ChatReaction` | `emoji`, `participantIds` |
| `EntityRef` | `product`, `entityId`, `label?` |

`meta` is an opaque extension for the host; the library carries it and never
writes it. Dates are ISO 8601 strings.

### Notification feed

`createNotificationFeed(engine, options?): NotificationFeed`

| Option | Description |
|---|---|
| `only` | `'all'` (default) or `'mentions'` |
| `maxItems` | maximum queued notifications |
| `isVisible` | `(conversationId) => boolean`; messages of visible conversations do not notify |
| `fallbacks` | `{ conversationTitle?, authorName? }` for unresolved names |

`NotificationFeed` members: `state` (`items`, `count`, `mentionCount`),
`subscribe(listener)`, `dismiss(id)`, `dismissAll()`,
`clearConversation(conversationId)`, `destroy()`. Each `ChatNotification`
has `id`, `conversationId`, `conversationTitle`, `authorId`, `authorName`,
`text`, `hasAttachments`, `kind` and `createdAt`.

### Constants

`MCH_VERSION` — the package version.

## `@mosaicoo/chat/adapters`

### `ChatDataAdapter`

```ts
interface ChatDataAdapter {
  load(): Promise<{ conversations: Conversation[] }>;
  loadMessages(conversationId: string, options?: { before?: string; limit?: number }): Promise<{ messages: ChatMessage[]; hasMore: boolean }>;
  append(message: ChatMessage): Promise<ChatMessage>;
  patch(message: ChatMessage): Promise<ChatMessage>;
  search?(query: string, options?: { conversationId?: string }): Promise<ChatMessage[]>;
  saveConversation?(conversation: Conversation): Promise<Conversation>;
  markRead?(conversationId: string, messageId: string): Promise<void>;
  uploadAttachment?(file: File): Promise<ChatAttachment>;
  exportConversation?(conversationId: string, format: ChatExportFormat): Promise<ChatExport>;
}
```

`ChatExportFormat` is `'json' | 'md'`; `ChatExport` is
`{ filename, mimeType, content }`.

### `ChatTransport`

```ts
interface ChatTransport {
  connect(onEvent: (event: TransportEvent) => void): () => void;
  send?(message: ChatMessage): Promise<void>;
  sendTyping?(conversationId: string): void;
}
```

`TransportEvent` is one of `message`, `message-updated`, `conversation`,
`delta` (`MessageDelta`: `conversationId`, `messageId`, `text`, `done`),
`typing`, `presence` and `read`.

### Binders

| Function | Description |
|---|---|
| `bindAdapter(engine, adapter, options?)` | persists engine changes through the adapter with optimistic updates; returns an unbind function. `options.onReadError(error, conversationId)` |
| `bindTransport(engine, transport, options?)` | applies transport events to the engine and sends outgoing messages and typing; returns an unbind function. `options.onSendError(error, message)` |
| `loadHistory(engine, adapter, conversationId, options?)` | loads a page of older messages into the engine; returns `{ hasMore }` |

### Reference implementations

| Export | Description |
|---|---|
| `MemoryChatAdapter` | in-memory adapter for demos and tests; `new MemoryChatAdapter({ conversations?, messages? })` |
| `RestChatAdapter` | `fetch`-based adapter for the [backend contract](backend-contract.md). Options: `baseUrl`, `headers?`, `fetchImpl?`, `searchEnabled?`, `uploadEnabled?`, `exportEnabled?`, `markReadEnabled?` (each flag exposes the matching optional method) |
| `ChatApiError` | error thrown by `RestChatAdapter`: `status` and `reason` (the server's `error` text) |
| `WsChatTransport` | WebSocket transport exchanging `TransportEvent` JSON frames. Options: `url`, `clientId?`, `participantId?`, `reconnect?`, `socketImpl?` |
| `buildExport(conversationId, conversation, messages, format, generatedAt?)` | reference export format, including tombstones |

## `@mosaicoo/chat/ui`

Angular standalone components with `OnPush` change detection. Inputs marked
with `*` are required.

### `MosChatScreen` — `<mos-chat-screen>`

Inputs: `engine*`, `locale` (`'pt-BR'`), `listUsers`, `features`
(`ChatScreenFeatures`), `layout`, `upload`, `search`, `summarize`,
`transcribeAudio`, `exportConversation`, `addParticipant`,
`maxAttachmentBytes`, `maxTextChars`, `highlight`
(`{ conversationId, messageId } | null`).

Outputs: `layoutChange` (`WorkspaceLayout`), `conversationSelect`
(`Conversation`), `messageSelect` (`ChatMessage`), `typing`, `loadOlder`,
`left` (conversation id).

Method: `openConversation(conversationId)`.

### `MosChatWorkspace` — `<mos-chat-workspace>`

Inputs: `engine*`, `layout*` (`WorkspaceLayout`), `locale`, `upload`,
`search`, `summarize`, `transcribeAudio`, `exportConversation`,
`addParticipant`, `listUsers`, `features` (`ChatPanelFeatures`),
`maxAttachmentBytes`, `maxTextChars`, `activeId`, `highlight`.

Outputs: `layoutChange`, `typing`, `loadOlder`, `left`.

`WorkspaceLayout` is `{ panes: { conversationId, size: 'S' | 'M' | 'L' }[] }`
and is fully serializable.

### `MosChatConversationPanel` — `<mos-chat-conversation-panel>`

Inputs: `engine*`, `conversationId*`, `hasMore`, `locale`, `upload`,
`search`, `summarize`, `transcribeAudio`, `exportConversation`,
`highlightMessageId`, `addParticipant`, `listUsers`, `features`,
`maxAttachmentBytes`, `maxTextChars`.

Outputs: `left`, `loadOlder`, `typing` (conversation id).

`ChatPanelFeatures`: `participants`, `addParticipant`, `mute`, `pin`,
`rename`, `archive`, `leave`, `export`, `search`, `files`. Omitted keys are
on. `ChatScreenFeatures` extends it with `dm`, `groups`, `workspace`,
`kinds` and `frame`.

### `MosChatConversationList` — `<mos-chat-conversation-list>`

Inputs: `engine*`, `activeId`, `showArchived`, `searchable` (`true`),
`search`, `searchPlaceholder`, `kindRail` (`true`), `locale`.
Outputs: `select` (`Conversation`), `messageSelect` (`ChatMessage`).

### `MosChatComposer` — `<mos-chat-composer>`

Inputs: `disabled`, `placeholder`, `replyTo`, `replyAuthor`, `editing`,
`canAttach`, `canRecord`, `mentionCandidates`, `allowEmpty`, `draft`
(`ChatDraft`: `{ key, text }`), `maxTextChars`.
Outputs: `submitted` (text), `typed`, `draftChange`, `filesPicked`,
`recorded` (`File`), `cancelReply`, `cancelEdit`.

### `MosChatMessage` — `<mos-chat-message>`

Inputs: `message*`, `author`, `own`, `showAuthor`, `quoted`
(`QuotedPreview`), `mentionNames`, `locale`, `canTranscribe`, `transcripts`
(`Record<attachmentId, ChatTranscript>`).
Outputs: `attachmentOpen`, `transcribe` (both `ChatAttachment`).

### `MosChatSearch` — `<mos-chat-search>`

Inputs: `engine*`, `search`, `conversationId`, `placeholder`, `minLength`
(`2`), `locale`, `autoFocus`. Output: `found` (`ChatMessage`).

### `MosChatSupportWidget` — `<mos-chat-support-widget>`

Inputs: `engine*`, `conversationId*`, `title`, `side` (`'right' | 'left'`),
`startOpen`, `upload`. Outputs: `openChange` (`boolean`), `typing`.

### Notifications

| Export | Description |
|---|---|
| `MosChatNotificationList` | `<mos-chat-notification-list>`; inputs `feed*`, `title`, `emptyLabel`, `locale`; outputs `open` (`ChatNotification`), `cleared` |
| `MosChatNotificationBell` | `<mos-chat-notification-bell>`; inputs `feed*`, `label`, `locale`; output `open` |
| `desktopNotificationsSupported()` | `true` when the Notifications API exists |
| `requestDesktopPermission()` | requests permission; call from a user gesture |
| `bindDesktopNotifications(feed, options?)` | shows OS notifications for the feed; options `onOpen`, `onlyWhenHidden`, `icon`, `labels`; returns an unbind function |

### Labels and helpers

| Export | Description |
|---|---|
| `MCH_LABELS` | injection token with the UI strings (`ChatUiLabels`) |
| `MCH_LABELS_PTBR`, `MCH_LABELS_EN` | Brazilian Portuguese (default) and English strings |
| `provideChatLabels(labels, base = MCH_LABELS_PTBR)` | provider that merges a partial set over `base` |
| `formatMessageTime(iso, locale?)`, `initials(name)` | formatting helpers |
| `DEFAULT_MAX_ATTACHMENT_BYTES` | `25 * 1024 * 1024` |
| `DEFAULT_MAX_TEXT_CHARS` | `8192` |

Types: `ChatUserDirectoryFn` (`(query) => Promise<readonly ChatParticipant[]>`),
`ChatSearchFn`, `ChatExportFile`, `ChatTranscript`, `QuotedPreview`,
`ChatDraft`, `ChatKindGroup`, `WorkspacePane`, `WorkspacePaneSize`.
