# Security Policy

## Supported versions

`@mosaicoo/chat` is distributed on npm. While the project is in the `0.x`
series, security fixes are applied to the **latest published version only**.

| Version | Supported |
| --- | --- |
| Latest `0.x` | ✅ |
| Older `0.x` | ❌ |

## Reporting a vulnerability

**Do not open a public issue for security problems.**

Report vulnerabilities privately through GitHub:

1. Go to the [Security tab](https://github.com/mosaicoo/mosaicoo-chat/security)
   of this repository.
2. Choose **Report a vulnerability**.
3. Describe the problem, the affected version and the steps to reproduce it.

This opens a private advisory visible only to you and the maintainers.

### What to include

- Affected version of `@mosaicoo/chat` and the entry point involved
  (`core`, `ui`, `adapters`).
- Angular version, browser and operating system.
- A minimal reproduction: a code snippet, or the message or conversation data
  that triggers the problem.
- Impact: what an attacker can achieve.

## Response

- **Acknowledgement:** within 5 business days.
- **Assessment and severity:** within 10 business days.
- **Fix:** released as a new version, with a GitHub Security Advisory crediting
  the reporter unless anonymity is requested.

Please allow the maintainers a reasonable period to publish a fix before any
public disclosure.

## Scope

In scope — problems in the published package that let untrusted data
compromise an application that embeds it:

- Script execution or HTML injection through message text, names, titles,
  attachment metadata or real-time events rendered by the UI components.
- Unsafe handling of attachment URLs (for example `javascript:` URLs reaching
  links, images or downloads).
- Prototype pollution or state corruption through data accepted by the engine,
  the adapters or the transports.
- Vulnerabilities in the contents of the published package.

Out of scope:

- **The reference server in `tools/dev-server`.** It is a development tool,
  not part of the package: it has no authentication and accepts requests from
  any origin. Never expose it to a network.
- **Authorization.** Permission checks in the engine and in the UI run in the
  browser and improve the user experience; enforcing permissions is the
  responsibility of your backend (see
  [docs/backend-contract.md](docs/backend-contract.md)).
- Vulnerabilities in Angular, the browser or other dependencies — report those
  upstream.
- Issues that require a malicious host application: the library runs with the
  privileges of the page that embeds it.
