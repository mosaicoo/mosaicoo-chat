# Integration guide

This guide shows how an application (the *host*) embeds `@mosaicoo/chat`.
The library does not know the host: it exposes an engine, components and
events, and the host decides navigation, persistence and layout.

## 1. The pieces the host creates

```ts
import { createChat, createNotificationFeed } from '@mosaicoo/chat/core';
import { RestChatAdapter, WsChatTransport, bindAdapter, bindTransport } from '@mosaicoo/chat/adapters';

const engine = createChat({ currentUserId, conversations, host, maxPinned: 3 });

const adapter = new RestChatAdapter({
  baseUrl: '/api/chat',
  headers: () => ({ Authorization: `Bearer ${token()}` }),
  searchEnabled: true,
  uploadEnabled: true,
  exportEnabled: true,
  markReadEnabled: true,
});

const unbindAdapter = bindAdapter(engine, adapter, {
  onReadError: (error) => notify(error),
});
const unbindTransport = bindTransport(engine, new WsChatTransport({ url, clientId }), {
  onSendError: (error) => notify(error),
});

const feed = createNotificationFeed(engine, { isVisible });
```

| Piece | Role |
|---|---|
| `ChatEngine` | session state and commands — the source of truth |
| `ChatDataAdapter` / `ChatTransport` | how the session talks to your backend ([backend contract](backend-contract.md)) |
| `NotificationFeed` | queue of pending notifications for your top bar |

Everything is per instance: there is no global state and no persistence of
its own. Call `engine.destroy()`, `feed.destroy()` and the functions returned
by the binders when the host view is destroyed.

**Optional adapter methods are capabilities.** `search`, `saveConversation`,
`markRead`, `uploadAttachment` and `exportConversation` are optional; when a
method is absent, the matching feature is not shown. Do not implement a method
that always rejects — leave it out.

**`onSendError`** reports failures to push a message through the transport.
The binder does not mark the message as `failed` by itself: with
`bindAdapter` in place the message has already been persisted, and only the
real-time fan-out failed. Without the callback the error goes to
`console.error`. In a transport-only setup (no adapter), mark the message
yourself:

```ts
onSendError: (_, message) =>
  engine.execute({ type: 'markFailed', conversationId: message.conversationId, messageId: message.id }),
```

The core is headless and does not choose a language. If you render your own
notification list, pass fallbacks for unresolved names; the library's
components already use their localized labels:

```ts
createNotificationFeed(engine, {
  isVisible,
  fallbacks: { conversationTitle: 'Conversation', authorName: 'Someone' },
});
```

## 2. The complete screen: `<mos-chat-screen>`

```html
<mos-chat-screen
  [engine]="engine"
  [listUsers]="searchUsers"
  [features]="{ workspace: false }"
  [layout]="savedLayout()"
  [upload]="uploadFn"
  [search]="searchFn"
  [summarize]="summarizeFn"
  [transcribeAudio]="transcribeFn"
  [exportConversation]="exportFn"
  [highlight]="focus()"
  (layoutChange)="saveLayout($event)"
  (messageSelect)="highlightMessage($event)"
  (left)="onLeft($event)"
  (typing)="onTyping($event)" />
```

The screen renders the action bar (new conversation, new group, archived
filter, layout mode), the conversation list and the conversation area. The
host provides what only it knows:

| Input | What it is | When absent |
|---|---|---|
| `listUsers` | `(query) => Promise<ChatParticipant[]>` — the users your application knows | creating conversations and adding participants are hidden |
| `features` | switches actions off (see below) | everything enabled |
| `layout` / `(layoutChange)` | persisted workspace layout | the screen keeps the layout in memory |

`listUsers` is a **capability** ("I can"), `features` is a **preference**
("I want"): `dm: true` without `listUsers` still shows no button.

### Features

`ChatScreenFeatures` switches parts of the screen off. Omitted keys are on.

| Key | Effect |
|---|---|
| `dm`, `groups` | creating direct conversations and groups |
| `archive` | the "Archived" filter in the list and the archive action in conversations |
| `workspace` | multiple conversations side by side; `false` forces single-conversation mode |
| `search` | the search box in the list and search inside conversations |
| `kinds` | the conversation-kind rail next to the list |
| `frame` | the screen background and the list card; turn off if your page already frames the chat |
| `participants`, `addParticipant`, `mute`, `pin`, `rename`, `leave`, `export`, `files` | conversation actions (see `ChatPanelFeatures`) |

### Layout modes

The screen opens in **single-conversation mode**: one conversation panel, no
grid. The segmented control in the bar switches to the **workspace**, where
several conversations stay open side by side, each with a size (`S`, `M`,
`L`), close and drag-to-reorder controls. Switching back to single mode does
not change the saved layout, so the workspace panes return as they were.
Panes closed in the workspace do not come back.

Below 640 px the screen becomes **master-detail**: the list fills the screen,
choosing a conversation replaces it with the panel, and a back button returns
to the list. The workspace mode is disabled at that width.

### Opening a conversation from outside

To open a conversation from a notification, a search result or another part
of your application, call the screen method — the screen knows the current
mode:

```ts
private readonly screen = viewChild(MosChatScreen);

open(conversationId: string) {
  this.screen()?.openConversation(conversationId);
}
```

To scroll to and highlight a message, bind `highlight` to
`{ conversationId, messageId }`.

## 3. Building your own shell

The screen is a composition of public components. Use them directly when you
need a different layout:

| Component | Use |
|---|---|
| `mos-chat-conversation-list` | conversation list with search and kind rail |
| `mos-chat-workspace` | grid of conversation panes driven by a `WorkspaceLayout` |
| `mos-chat-conversation-panel` | a single conversation: header, messages, composer |
| `mos-chat-composer`, `mos-chat-message` | lower-level building blocks |

The conversation panel accepts the same capabilities and features as the
screen, which makes it suitable for drawers and side panels inside other
views:

```html
<mos-chat-conversation-panel
  [engine]="engine"
  [conversationId]="conversationId"
  [listUsers]="searchUsers"
  [upload]="uploadFn"
  [features]="{ archive: false, export: false }"
  (left)="closeDrawer()" />
```

## 4. Conversation behavior

### Messages

Each message has an action menu (an arrow in the corner of the bubble) with
quick reactions, reply, copy, forward, edit and delete. Delete asks for
confirmation. *Copy* is shown only when `navigator.clipboard` is available,
which requires a secure context (HTTPS or localhost). On touch devices the
menu arrow is always visible.

Drafts are kept per conversation while the session lives and are cleared on
send. Messages are grouped by day.

### Rendering window

A panel keeps at most the latest 200 messages in the DOM. "Load earlier
messages" first reveals messages already in memory and only then emits
`(loadOlder)`, so the host loads more history from the server only when
needed. When a highlighted message is older than the window, the window grows
to include it.

### Participants and governance

For non-direct conversations the conversation menu offers:

| Item | Shown to |
|---|---|
| Participants | every participant |
| Leave conversation | participants who are not the owner (the owner must transfer ownership first) |
| Rename, Archive | owners and admins |

In the participant list, only the owner changes roles (and never their own);
granting *Owner* transfers ownership and the previous owner becomes admin.
Owners and admins remove participants, but never themselves or the owner.

**Adding participants.** With `listUsers`, the panel opens the library's
people picker; people already in the conversation are not offered. A host
that prefers its own picker passes `addParticipant: (conversationId) => void`,
which takes precedence. The action is shown only to owners and admins.

Muting and pinning are personal preferences available in any conversation.
Muting suppresses alerts, not facts: the notification feed ignores the
conversation, while its unread count stays visible. A mention still notifies
a user who muted the conversation. Pinned conversations are listed first,
up to `maxPinned` (default 3).

`(left)` is emitted when the current user leaves a conversation, so the host
can close the pane or navigate.

### Attachments and limits

With the `upload` capability the composer shows the attachment and
microphone buttons. Files are uploaded before the message is sent.

| Input | Default | Meaning |
|---|---|---|
| `maxAttachmentBytes` | `DEFAULT_MAX_ATTACHMENT_BYTES` (25 × 1024 × 1024) | files above the limit are refused before upload; `0` disables the check |
| `maxTextChars` | `DEFAULT_MAX_TEXT_CHARS` (8192) | text above the limit cannot be sent; `0` disables the check |

Text length is measured with JavaScript `String.length` (UTF-16 code units)
on the trimmed text. A counter appears in the last 10% of the limit; text over
the limit is kept so the user can shorten it.

Set both values to what your server accepts — the server remains the
authority. When the server rejects a request with a body `{ "error": "..." }`,
`RestChatAdapter` exposes the text as `ChatApiError.reason` and the UI shows
it. Custom adapters should expose `reason` the same way.

### Images

Clicking an image opens a viewer over the panel, with previous/next
navigation across the images of the conversation and a download button. The
download fetches the file as a blob, because the `download` attribute is
ignored for cross-origin URLs. Your attachment server must return
`Access-Control-Allow-Origin` for the application origin; otherwise the
viewer opens the file in a new tab and shows a notice.

### Voice messages and transcription

The microphone opens a recording bar with discard, elapsed time, a live
waveform, pause and send. While paused, the recorded audio can be played back
(a cursor follows the waveform) and recording can resume. Recording requires
a secure context, microphone permission and `MediaRecorder`; where
`MediaRecorder.pause()` is unavailable the pause button is disabled. Sending
publishes the audio as its own message. Destroying the panel stops the
microphone.

Transcription is a capability:

```html
<mos-chat-screen [transcribeAudio]="transcribe" />
```

```ts
transcribe = (attachment: ChatAttachment): Promise<string> =>
  firstValueFrom(this.http.post(`/api/chat/attachments/${attachment.id}/transcribe`, {}, { responseType: 'text' }));
```

With it, audio messages show a *Transcribe* button. An empty response is
treated as a failure, and repeated clicks do not start a second request. The
transcription is kept for the session only; to persist it, store it on your
side.

### Search

Search inside a conversation always works on the messages already loaded:
matching ignores case and accents, matches parts of words, and requires every
term of a multi-word query. Matches are highlighted. When the `search`
capability is provided, server results for older history are appended after
the local ones, without duplicates.

The conversation list has an integrated search box. It filters conversations
by title locally and, with `search`, adds a *Messages* section with server
results. `searchable: false` removes the box. `MosChatSearch` is exported for
custom placements.

## 5. Notifications

If your top bar already has a notifications button, render only the list
inside your existing overlay and read the count from the feed:

```ts
readonly feed = createNotificationFeed(this.engine, {
  isVisible: (id) => this.layout().panes.some((pane) => pane.conversationId === id),
});
```

```html
<mos-chat-notification-list [feed]="feed" (open)="openConversation($event)" />
```

`feed.state.count` is the badge value, and `feed.subscribe()` notifies
changes. Without a button of your own, use
`<mos-chat-notification-bell [feed]="feed" (open)="...">`.

A notification is a call to action, not history: when its message is deleted
before being read, the notification is removed and the unread count
decreases (the conversation keeps the "message deleted" tombstone); when the
message is edited, the notification shows the current text; reading the
conversation clears its notifications.

### Desktop notifications (opt-in)

```ts
if (desktopNotificationsSupported()) {
  // must be called from a user gesture
  const permission = await requestDesktopPermission();
  if (permission === 'granted') {
    this.unbindDesktop = bindDesktopNotifications(feed, {
      onOpen: (notification) => this.openConversation(notification),
      onlyWhenHidden: true,
    });
  }
}
```

A desktop notification already shown is closed when it leaves the feed.

## 6. AI conversations

The library does not call any language model. Your backend produces the
answer and sends it through the transport:

1. The user sends a message in an `ai` conversation; it goes out like any
   other message.
2. The backend answers with an optional `typing` event, then a `message`
   with empty text (the shell), then `delta` events
   (`{ conversationId, messageId, text, done }`). `bindTransport` accumulates
   them and the bubble grows in real time.
3. **Summary**: the `summarize` capability,
   `(conversationId, messages) => Promise<string>`, shows a summarize button
   and displays the result in a dismissible banner.
4. **Semantic search** is the same `search` capability; the backend decides
   whether the index is lexical or vector-based.

Model credentials belong to your backend, never to the browser.

## 7. Chat outside the chat screen

Keep `core` and `adapters` in the application shell, so other views can use
the engine without loading the UI:

```ts
engine.execute({ type: 'send', conversationId: 'team-finance', text: 'Proposal 482 is blocked.' });
```

**Entity threads.** A conversation can be anchored to a record of your
application (`kind: 'entity-thread'` with an `entityRef`). Deriving the id
from the entity makes the operation idempotent:

```ts
const conversationId = `th-${entity.product}-${entity.entityId}`;
if (!engine.query.conversation(conversationId)) {
  engine.execute({
    type: 'createConversation',
    conversation: { id: conversationId, kind: 'entity-thread', entityRef: entity, participants },
  });
}
```

Declare the creator's role: a participant without a role who creates the
conversation becomes its owner, and only owners and admins can add
participants. Deciding who may see an entity's thread belongs to your
backend.

**UI in another bundle.** If the UI is loaded from a separate bundle (for
example a micro-frontend) while the engine lives in the shell, the two may run
different versions of the package. `projects/chat/src/boundary-contract.spec.ts`
freezes the call surface of the objects that cross that boundary
(`ChatEngine`, `query`, `NotificationFeed`); a change there is breaking.

## 8. Support widget

`MosChatSupportWidget` is a launcher bubble with a conversation panel and an
unread counter, for visitors on a website:

```ts
const { visitorId, conversation } = await fetch(`${api}/api/chat/support/sessions`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, visitorId: localStorage.getItem('visitor') }),
}).then((response) => response.json());

const engine = createChat({ currentUserId: visitorId, conversations: [conversation] });
bindAdapter(engine, adapter);
bindTransport(engine, new WsChatTransport({ url, clientId, participantId: visitorId }));
```

```html
<mos-chat-support-widget [engine]="engine" [conversationId]="conversation.id" />
```

The visitor's identity is created by your backend
(`POST /support/sessions`, see the [backend contract](backend-contract.md)).

For sites that do not use Angular, `projects/site-widget` packages the same
flow into a single ES module (`npm run build:widget`):

```html
<script
  type="module"
  src="https://chat.example.com/widget/mosaicoo-chat-widget.js"
  data-mosaicoo-chat
  data-name="Visitor"
  data-subject="Spring campaign"></script>
```

Supported attributes: `data-api` (API origin, defaults to the page origin),
`data-name`, `data-subject`, `data-side` (`right` or `left`) and
`data-storage-key`. Because the bundle is an ES module,
`document.currentScript` is `null`; the `data-mosaicoo-chat` attribute is how
the script finds its own tag.

## 9. Exporting history

The `exportConversation` capability,
`(conversationId, format: 'json' | 'md') => Promise<ChatExportFile>`, adds
export items to the conversation menu. The backend builds the file, since
only it has the complete history. `buildExport` in
`@mosaicoo/chat/adapters` is the reference format; deleted messages appear
as tombstones in the export.

## 10. Localization and theming

UI strings come from the `MCH_LABELS` injection token. The default is
Brazilian Portuguese (`MCH_LABELS_PTBR`); English is available as
`MCH_LABELS_EN`:

```ts
providers: [provideChatLabels(MCH_LABELS_EN)];                  // English
providers: [provideChatLabels({ send: 'Post' }, MCH_LABELS_EN)]; // partial override
```

Components also have a `locale` input (default `'pt-BR'`) used for dates and
times.

Components read `--mch-*` custom properties, each with a fallback chain:
`var(--mch-token, var(--host-token, default))`. Import
`@mosaicoo/chat/styles/chat-tokens.css` for the default light theme and the
dark theme under `[data-theme='dark']`, and override any `--mch-*` token. See
[architecture](architecture.md#theming) for the host tokens the library
recognizes.

## 11. Integration checklist

1. Create the engine and the adapter, plus a transport for real time.
2. Call `bindAdapter` and `bindTransport`; keep the returned unbind
   functions.
3. Create the notification feed with an `isVisible` that reflects what is on
   screen.
4. Pass capabilities (`upload`, `search`, `summarize`, `transcribeAudio`,
   `exportConversation`, `listUsers`) only when your backend supports them.
5. Implement `markRead` in your adapter; without it unread counts return
   after a reload and read receipts are not sent.
6. Set `maxAttachmentBytes` and `maxTextChars` to your server limits.
7. Destroy the engine, the feed and the bindings when leaving the view.
