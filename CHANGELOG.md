# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## 0.23.0 (2026-12-10)

First release published from the public repository.

### ⚠ BREAKING CHANGES

* **license:** the package is distributed under the **MIT** license (`LICENSE` at the repository root and in the package). Versions 0.1.0 to 0.22.0, already published on npm, remain under Apache-2.0 and are not changed or republished.
* **docs:** the documentation no longer describes the integration with a specific platform.

### Features

* **license:** MIT `LICENSE` ("Copyright (c) 2026 Mosaicoo") at the root and in the published package
* **icons:** attribution to the Feather (MIT) and Lucide (ISC) icon sets in `THIRD-PARTY-NOTICES.md`, included in the package

### Bug Fixes

* **playground:** the AI assistant (Ollama) address is no longer hard-coded — defaults to `http://localhost:11434`, configurable with `?ollama=http://host:11434`
* **playground:** unit tests aligned with the single-conversation default

## 0.22.0 (2026-10-26)

### ⚠ BREAKING CHANGES

* **deps:** the `@angular/core`, `@angular/common`, `@angular/cdk` and `@angular/forms` peer ranges change from `>=21 <23` to `>=22 <23`. Applications on Angular 21 stay on the 0.21.x line. Bundles that share the package as a singleton must upgrade Angular and `@mosaicoo/chat` together.

### Features

* **deps:** Angular 22, CDK 22 and TypeScript 6

## 0.21.0 (2026-08-13)

### Features

* **search:** local search inside conversations that matches parts of words and ignores case and accents, with highlighted matches; server results are appended for older history
* **audio:** `transcribeAudio` capability with a *Transcribe* action on audio messages

## 0.20.0 (2026-08-13)

### Features

* **panel:** the standalone conversation panel accepts `listUsers` (built-in people picker for adding participants) and `features`

## 0.19.0 (2026-08-12)

### Features

* **screen:** opens in single-conversation mode by default
* **composer:** maximum text length with validation before sending (`maxTextChars`, default 8192)

## 0.18.0 (2026-08-12)

### Bug Fixes

* **composer:** the microphone button stays next to the attachment button and the send button always sends; the paused recording preview shows a playback cursor on the waveform

## 0.17.0 (2026-08-12)

### Features

* **ui:** voice recording bar with live waveform, pause with playback and resume

## 0.16.0 (2026-08-12)

### Features

* **adapters:** the error text returned by the server is shown to the user (`ChatApiError.reason`)

## 0.15.0 (2026-08-12)

### Features

* **ui:** maximum attachment size validated before upload (`maxAttachmentBytes`, default 25 MiB)

## 0.14.0 (2026-08-12)

### Features

* **ui:** master-detail layout on narrow screens; message menu reachable on touch devices

### 0.13.1 (2026-08-12)

### Bug Fixes

* **ui:** a single clear button in search boxes, and a close button in the participants panel

## 0.13.0 (2026-08-12)

### Features

* **ui:** the selected conversation is highlighted in the list and in the workspace, and scrolled into view

## 0.12.0 (2026-08-12)

### Features

* **ui:** screen frame and redesigned action bar (tonal and outline buttons, archived filter chip, layout segmented control)

### 0.11.2 (2026-08-12)

### Bug Fixes

* **ui:** lighter title and list typography

### 0.11.1 (2026-08-12)

### Bug Fixes

* **ui:** menus position themselves within the viewport instead of being clipped

## 0.11.0 (2026-08-12)

### Features

* **ui:** image viewer with navigation and download

## 0.10.0 (2026-08-12)

### Performance

* **ui:** rendering window in the conversation panel (at most 200 messages in the DOM)

## 0.9.0 (2026-08-12)

### Features

* **core:** mute conversation — suppresses alerts while keeping unread counts; mentions still notify

## 0.8.0 (2026-08-12)

### Features

* **ui:** conversation-kind rail, message actions menu, day separators and per-conversation drafts

## 0.7.0 (2026-08-11)

### ⚠ BREAKING CHANGES

* **ui:** in single-conversation mode the screen no longer renders `.mch-pane` / `.mch-pane-bar`; target `mos-chat-conversation-panel` instead.

### Features

* **ui:** single-conversation mode renders the conversation panel directly, and switching modes preserves the workspace layout

## 0.6.0 (2026-08-11)

### Features

* **ui:** `MosChatScreen`, a complete chat screen driven by a user directory provided by the host

## 0.5.0 (2026-08-11)

### Features

* **ui:** a single conversation fills the workspace; participant management (roles, removal, leaving)

## 0.4.0 (2026-08-11)

### Features

* **adapters:** read receipts as an optional adapter capability (`markRead`)
* **playground:** demo of the engine used outside the chat screen

## 0.3.0 (2026-08-11)

### Features

* **support:** embeddable support widget and conversation export

## 0.2.0 (2026-08-11)

### Features

* AI conversations with streaming answers, summaries and a demo assistant
* **dev-server:** reference server (SQLite and WebSocket) and end-to-end tests against it
* **playground:** optional local LLM through Ollama (`?ai=ollama`)

### Bug Fixes

* **core,adapters:** consistency of the optimistic flow, transport failures and feed fallbacks
* **core,ui:** pending notifications follow their message (removed when deleted, updated when edited)

## 0.1.0 (2026-08-10)

### Features

* headless conversation engine with optimistic updates
* channels and governance with an optional host veto
* conversation list, panel and composer
* multi-conversation workspace
* attachments, voice messages, forwarding and mentions
* SVG icons, pinning, inline renaming and workspace configuration
* real time through `bindTransport` and the reference `RestChatAdapter`
* search and notification feed
* end-to-end tests, release pipeline and translatable UI strings

### Bug Fixes

* **ui:** search integrated into the conversation list
* **ui:** pinned indicator placed under the time in list items

### Refactoring

* **ui:** workspace reordering uses Angular CDK drag and drop
