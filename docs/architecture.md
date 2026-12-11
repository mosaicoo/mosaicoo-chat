# Architecture

`@mosaicoo/chat` keeps the conversation logic independent of any host
application. The host owns persistence, real time, identity and navigation;
the package owns the conversation model, its rules and the user interface.

## Package layout

```
@mosaicoo/chat            re-exports core + ui
@mosaicoo/chat/core       headless engine — plain TypeScript, no dependencies
@mosaicoo/chat/ui         Angular standalone components (OnPush, signals)
@mosaicoo/chat/adapters   ChatDataAdapter, ChatTransport, binders, references
```

- The core imports neither Angular, the DOM nor RxJS. The UI uses only the
  core's public API.
- The model is fully serializable: conversations, messages and participants
  can travel over the network or be stored without conversion. Host-specific
  data goes into the opaque `meta` field.
- The repository also contains the playground application
  (`projects/playground`), the embeddable support widget
  (`projects/site-widget`) and a reference server (`tools/dev-server`), none
  of which are published.

## Conversation kinds

| Kind | Use |
|---|---|
| `dm` | direct conversation between two users |
| `channel` | team or department groups with roles; `broadcast: true` makes it read-only for non-admins |
| `support` | customer support with an external participant |
| `ai` | assistant conversation with streamed answers |
| `entity-thread` | thread anchored to a record of the host (`entityRef`) |

## Engine

`createChat` returns a `ChatEngine` with an immutable store. Every change is
a command (`engine.execute(command)`), which returns `{ ok, error?,
messageId? }` instead of throwing. Commands emit events: `before:*` events
can be canceled, `after:*` events notify listeners, and `persist:error`
reports persistence failures. Real-time events enter through `applyRemote`
and never trigger persistence.

Snapshots are shallowly frozen: the snapshot, the lists, the messages and the
participant arrays. Nested structures (`attachments`, `reactions`, `meta`,
`entityRef`) are not frozen, to avoid deep-freezing long lists on every
change; they must be treated as read-only.

There is no module-level state. Two engines never see each other's data, and
the package stores nothing by itself. Multi-tenancy is the host's concern:
the word *tenant* does not appear in the API.

## Optimistic persistence

`bindAdapter(engine, adapter)` connects engine events to the adapter:

- a sent message starts as `sending` and becomes `sent` with the server's
  canonical version; a rejected send becomes `failed` and can be resent;
- a rejected edit, delete or reaction reverts to the previous version;
- both cases emit `persist:error`.

Consistency rules enforced by the binder:

1. **Serial queue per entity.** Operations on the same message or
   conversation never run in parallel, so a late response cannot overwrite a
   newer change. Without pending operations, persistence starts immediately.
2. **The canonical version does not override newer local changes.** If the
   message changed while the request was in flight, only server-owned fields
   (`status`, `createdAt`) are taken from the response.
3. **Status never goes backwards.** A response that echoes `sending` (or omits
   the status) becomes `sent` on append and keeps the current status on patch.
4. **Rollback is non-destructive.** A failure reverts only if the local state
   is still the one produced by that operation; otherwise it only emits
   `persist:error`.

A transport failure is not a message failure: `bindTransport` reports it
through `onSendError` and does not mark the message as `failed`, because with
an adapter the message is already persisted.

## Permissions

Two layers decide what a user may do:

1. **Engine rules** (always on): owners and admins manage channels
   (archive, rename, participants); only the owner changes roles; granting
   `owner` transfers ownership and the previous owner becomes admin; the
   owner cannot be removed and cannot leave without transferring ownership;
   any other member can leave; direct conversations have no management;
   archived conversations refuse messages, edits and reactions; broadcast
   channels refuse messages from non-admins, while reactions stay allowed.
   Pinning and muting are personal preferences.
2. **Host veto** (optional): `ChatHostContext.can(action, context)` runs after
   the engine rules and can only restrict; a `false` result fails the command
   with `forbidden-by-host`.

The UI hides actions the current user cannot perform. These checks run in
the browser and improve the experience; the server must enforce every rule
again (see the [backend contract](backend-contract.md)).

## Capabilities and features

Optional functionality follows two rules used across the package:

- **Capabilities** are functions or adapter methods provided by the host
  (`listUsers`, `upload`, `search`, `summarize`, `transcribeAudio`,
  `exportConversation`, `addParticipant`, the optional `ChatDataAdapter`
  methods). When a capability is absent, the feature is not shown.
- **Features** (`ChatScreenFeatures`, `ChatPanelFeatures`) let the host switch
  off functionality it supports but does not want to offer. Turning off a
  feature also turns off its behavior, not only its button — for example
  `workspace: false` forces single-conversation mode.

## User interface

- **Single and multi-conversation modes.** `MosChatScreen` opens in
  single-conversation mode; the workspace mode shows several panes side by
  side, with sizes `S`, `M` and `L`, reordered by dragging (Angular CDK). The
  layout is a serializable value controlled by the host.
- **Rendering window.** A panel keeps at most 200 messages in the DOM, which
  keeps re-layout cost low in long conversations without viewport
  virtualization (which would conflict with sticking to the bottom, stable
  pagination and scrolling to a highlighted message).
- **Narrow screens.** Below 640 px (`matchMedia`) the screen switches to
  master-detail and disables the workspace mode. Actions that depend on hover
  are always visible on devices without hover.
- **Floating menus** use `position: fixed` and position themselves within the
  viewport. Inside an ancestor with a CSS `transform` (which becomes the
  containing block), the offset is measured and compensated.
- **Accessibility.** Interactive elements are buttons with accessible names,
  menus move focus and close with Escape, and status updates use live
  regions.

## Theming

Components read `--mch-*` custom properties. Each internal use follows the
chain `var(--mch-token, var(--host-token, default))`, so a host whose design
system already defines the tokens below is followed automatically, and any
`--mch-*` token can be overridden.

`projects/chat/styles/chat-tokens.css` defines every `--mch-*` token with a
light theme and a dark theme under `[data-theme='dark']`.

Host tokens recognized as fallbacks: `--brand-primary`, `--color-primary`,
`--color-primary-container`, `--color-on-primary-container`,
`--color-surface`, `--color-panel`, `--color-panel-3`, `--color-foreground`,
`--color-muted`, `--color-border`, `--color-border-strong`,
`--color-danger`, `--font-sans`, `--radius-sm`, `--radius-md`, and the type
scale `--type-title-md-*`, `--type-body-md-size`, `--type-body-sm-*`,
`--type-label-md-weight`, `--type-label-sm-*`, `--type-caption-size`.
The support widget also falls back to `--mos-primary`, `--mos-surface`,
`--mos-outline` and `--mos-font-body`.

## Dependencies

| Kind | Package |
|---|---|
| dependency | `tslib` |
| peer | `@angular/core`, `@angular/common`, `@angular/cdk` (`>=22 <23`) |
| optional peer | `@angular/forms` |

The core has no runtime dependencies.

## Known limitations

- **No viewport virtualization.** Very long conversations rely on the
  rendering window and on paginated loading.
- **`meta` is not validated.** The library carries `meta` without inspecting
  it; size limits imposed by your server must be checked where `meta` is
  written.
- **Transcriptions are not persisted** by the library; they live for the
  session.
- **Entity threads** created on the client derive participants from the host;
  a server endpoint is the place to decide who may see a thread.
- **Default UI language** is Brazilian Portuguese; English is provided through
  `provideChatLabels(MCH_LABELS_EN)`.
