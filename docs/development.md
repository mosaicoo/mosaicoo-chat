# Development

## Requirements

- Node.js `^22.22.3` or `^24.15.0` (CI uses Node 24) and npm.
- A Chromium browser for end-to-end tests (`npx playwright install chromium`).

## Repository layout

| Path | Contents |
|---|---|
| `projects/chat` | the published library (`core`, `ui`, `adapters`, `styles`) |
| `projects/playground` | demo application used for development and end-to-end tests |
| `projects/site-widget` | the support widget packaged as a standalone ES module |
| `tools/dev-server` | reference server implementing the [backend contract](backend-contract.md) |
| `e2e` | Playwright end-to-end tests |
| `scripts` | release helpers (`health-gate.mjs`, `strip-maps.mjs`, `version-updater.cjs`) |
| `tools/check-styles-backticks.mjs` | guard against backticks inside component `styles`/`template` literals |

## Scripts

| Command | What it does |
|---|---|
| `npm ci` | install dependencies from the lockfile |
| `npm run lint` | ESLint for the library, the playground and the widget (TypeScript, inline templates, template accessibility) |
| `npm start` | serve the playground at `http://localhost:4200` |
| `npm run build` | build the library into `dist/chat` |
| `npm run build:release` | build the library and strip source maps (what is published) |
| `npm test` | backtick guard + library unit tests (Vitest), including the public API snapshot |
| `npm run test:playground` | playground unit tests |
| `npm run build:playground` | production build of the playground |
| `npm run build:widget` | build the support widget bundle |
| `npm run e2e` | build the widget and run the Playwright suite |
| `npm run health-gate` | validate the built package: exports, tarball contents, runtime import, installation from the tarball |
| `npm run dev:server` | start the reference server on port 4750 |
| `npm run dev:server:reset` | reset the reference server database |

`npm run health-gate` does not build; run `npm run build:release` first.

## Playground options

The playground reads a few query parameters:

| Parameter | Effect |
|---|---|
| `?user=<id>` | sign in as another demo user (open two windows to see real-time updates through `BroadcastChannel`) |
| `?backend=1` or `?backend=http://host:port` | use `RestChatAdapter` and `WsChatTransport` against the reference server |
| `?bulk=<n>` | seed a conversation with `n` messages to inspect rendering cost |
| `?ai=ollama` | answer AI conversations with a local Ollama instance instead of the deterministic demo assistant |
| `?ollama=http://host:11434` | Ollama address (default `http://localhost:11434`) |

Without parameters the playground uses an in-memory adapter and a
deterministic assistant, which is what the tests use.

## Tests

- **Unit tests** (Vitest with jsdom) live next to the code as `*.spec.ts`.
  `projects/chat/src/api-surface.spec.ts` freezes the runtime exports of each
  entry point, and `boundary-contract.spec.ts` freezes the call surface of
  objects shared across bundles. Update them only for intended API changes.
- **End-to-end tests** (Playwright) run against the playground on port 4720.
  Chromium starts with a fake microphone so voice recording is covered.
  Playwright also starts the reference server on port 4751 with a fresh
  database, used by the `backend` and `support` suites.

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and on pull requests,
with read-only permissions:

1. `npm ci`
2. `npm audit --omit=dev --audit-level=high` (runtime dependencies)
3. `npm run lint`
4. `npm run build:release`
5. `npm test`
6. `npm run health-gate`
7. `npm run test:playground`
8. `npm run build:playground`
9. a separate job runs `npm run e2e`

Actions are pinned to commit SHAs and checkouts do not persist credentials.

Pull requests must pass both jobs.
