# Contributing to mosaicoo-chat

Thanks for taking the time to contribute. This guide covers how to set up the
project, the checks your change must pass and how pull requests are reviewed.

By contributing you agree that your contributions are licensed under the
[MIT License](LICENSE), the same license that covers this project.

## Code of conduct

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting problems

- **Bugs, feature requests, documentation and questions:** open an
  [issue](https://github.com/mosaicoo/mosaicoo-chat/issues/new/choose).
- **Security vulnerabilities:** do **not** open an issue — follow
  [SECURITY.md](SECURITY.md).

A good bug report includes the version of `@mosaicoo/chat`, your Angular
version, your browser and a minimal reproduction.

## Requirements

- **Node.js** `^22.22.3` or `^24.15.0` (CI uses Node 24).
- **npm** — the repository ships a `package-lock.json`; install with `npm ci`.

## Getting started

```bash
git clone https://github.com/mosaicoo/mosaicoo-chat.git
cd mosaicoo-chat
npm ci
npm start
```

`npm start` serves the playground at `http://localhost:4200`. The playground
uses an in-memory adapter by default; see
[docs/development.md](docs/development.md) for the reference server and the
other options.

## Building and testing

```bash
npm run lint               # ESLint (TypeScript, inline templates, accessibility)
npm run build:release      # build the library as published
npm test                   # library unit tests, including the public API snapshot
npm run health-gate        # validate the built package (run after build:release)
npm run test:playground    # playground unit tests
npm run e2e                # end-to-end tests (Playwright, Chromium)
```

Install the Playwright browser once with `npx playwright install chromium`.
All of these run in CI and must pass before a pull request can be merged.

### Changing the public API

`projects/chat/src/api-surface.spec.ts` freezes the runtime exports of each
entry point. If your change intentionally adds, removes or renames an export,
update the snapshot in the same commit and explain the change in the pull
request. Removals and renames are breaking changes.

`projects/chat/src/boundary-contract.spec.ts` freezes the methods and arity of
the objects that cross bundle boundaries (`ChatEngine`, `query`,
`NotificationFeed`). Changing them is also a breaking change.

### Guidelines

- The core (`projects/chat/core`) must not import Angular, the DOM or RxJS.
- Components are standalone, use `OnPush` change detection and signals.
- New optional functionality follows the capability rule: when the host does
  not provide the function or adapter method, the feature is not shown.
- Styles use `--mch-*` custom properties with fallbacks (see
  [docs/architecture.md](docs/architecture.md#theming)).
- Do not use backticks inside component `styles` or `template` literals;
  `npm test` checks this.
- UI strings go into `ChatUiLabels` in both `MCH_LABELS_PTBR` and
  `MCH_LABELS_EN`.

## Commit messages

The project follows [Conventional Commits](https://www.conventionalcommits.org).
The changelog and the version bump are generated from the commit history, so
the format matters:

```
<type>(<optional scope>): <short description>
```

- `feat`, `fix`, `perf` and `refactor` appear in the changelog; `docs`,
  `test`, `build`, `ci` and `chore` do not.
- Breaking changes: add `!` after the type and a `BREAKING CHANGE:` footer.
  The footer is copied into the changelog, so keep it self-contained.
- Write commit messages in English.

Examples:

```
feat(ui): add a close button to the participants panel
fix(adapters): keep the server error text in ChatApiError.reason
```

## Pull requests

1. Create a branch from `main`.
2. Make your change, with tests for new behavior and fixes.
3. Run the build and the test suites locally.
4. Open the pull request and fill in the template.
5. Keep the pull request focused: one logical change per pull request.

A maintainer reviews every pull request. Changes to the areas listed in
[.github/CODEOWNERS](.github/CODEOWNERS) — the published library, the public
API, CI, release tooling and governance files — require a code owner's
approval.

## Releases

Releases are made by maintainers; see
[docs/releasing.md](docs/releasing.md).
