# Security

This extension is a **visual layer**. It is designed so that Slack cannot tell it to do anything, and so that it
cannot make Slack do anything it would not do for you clicking its own sidebar.

## Guarantees and how each one is enforced / verified

| Guarantee | Enforcement | Verified by |
|---|---|---|
| Never modifies, moves, replaces or removes Slack-owned DOM | All UI lives in one `<slack-productivity-strip>` host appended to `<html>`, inside a **closed Shadow DOM**. The Slack adapter has no write operations. | Unit test: adapter source contains no DOM-mutating calls and no `addEventListener`. E2E: a `MutationObserver` over the whole document during a full session of use records **0** mutations; serialized `<html>`, `<body>` attributes, title and stylesheets are byte-identical before/after (overlay mode). **Default "reserve space" mode** additionally adds one adopted stylesheet (`html{padding-top:28px…}`) - a layout rule only, no Slack node touched - removed on OFF; switchable to overlay. |
| Adds no listeners to Slack elements | Listeners only on our own shadow tree and on `window` (see below). | E2E via Chrome DevTools Protocol, inspecting the extension's isolated world: 0 listeners on Slack nodes, `document`, `body`, `<html>`. |
| Does not read messages, drafts, attachments or history | The adapter reads only `href` + short name text of conversation links, excludes `main`, message list, composer, dialogs and menus, and uses the tab title/URL for the current conversation. | E2E: the mock page contains a secret message, an unsent draft and a link inside a message; none appears in the UI, diagnostics or `chrome.storage`. |
| No network, no telemetry | No `fetch`/XHR/WebSocket/beacon anywhere; `connect-src 'none'` on extension pages; no host permissions. | Static test greps every shipped JS file; E2E records every request made by the browser during a full session - only the test's own page loads. |
| No cookies, tokens, auth, storage of Slack | No `cookies`, `webRequest`, `scripting`, `tabs`, `history` APIs; no `document.cookie`, `localStorage`, `indexedDB`; no Slack globals or React internals touched. | Static test. |
| No private/undocumented Slack APIs, no monkey-patching, no request interception | None are used; no MAIN-world injection, no `replaceState`, no forced `location.reload`. The only history use is one `history.pushState` + a standard `popstate` event in `navigator.js` (see Fails safe), gated by a setting. | Static test: History API / `location.replace` appear only in `navigator.js`. |
| Navigation uses Slack's own mechanism | A single synthetic click on **Slack's own sidebar link**, so Slack's router handles it as a normal in-app navigation. | E2E: exactly one click on Slack's anchor; four independent no-reload signals; browser Back/Forward keep working. |
| Fails safe | If Slack does not handle the click, our click's default action is cancelled first. A conversation Slack is not listing is opened by (a) pushing Slack's own URL for it with the standard History API and firing `popstate`, exactly what Back/Forward do, so Slack's own router reacts (nothing of Slack is called or patched; success is verified by the tab title changing, and after two failures with no success it is no longer attempted; Settings switch `softNav`), then (b) if Slack did not react, loading that URL (a normal page load). The page-load fallback is on by default and can be switched off in Settings, which shows a short message instead. | E2E with a router that ignores clicks and with a conversation absent from the sidebar, in both settings. A mutation test (guard removed) confirmed the test detects a real reload. |
| OFF restores Slack | Turning off removes the host, all observers and all listeners. | E2E: after OFF, the document HTML is **identical** to a page where the extension never ran; the extension has 0 listeners left. Data stays saved. |
| Stored data is validated | Everything read from storage or an import file is sanitized (ids, lengths, colors, control/bidi characters). Rendering uses `textContent` only. | Unit tests with hostile input; static test forbids `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`DOMParser`/`eval`; E2E hostile label (`<img onerror>`) stays inert text. |
| Minimal permissions | `storage` only; one match pattern; no `web_accessible_resources`. | Static test on the manifest. |

## Listeners and observers the extension does register

* While the strip is on: `popstate`, `hashchange` (read the URL to follow Slack's route changes), `error`/`unhandledrejection`
  (only react to errors whose stack is in *our* files), and the Navigation API's `currententrychange` (read-only).
* While one of our dropdowns/menus/popovers is open: `pointerdown`, `keydown` (Escape) and `resize` on `window`, removed on close.
  Escape that only closes **our** dropdown is consumed so Slack does not also treat it as its own Esc (mark-as-read).
* Keyboard, input, paste and composition events that originate in the extension's own text fields stop at its shadow boundary, so typing in
  an extension field can never reach Slack's handlers (and is never mistaken for typing into the message box).
* One `MutationObserver` (`childList`, debounced 400 ms) **scoped to the sidebar container only**. If the only common
  ancestor of the links is the whole page, no observer is installed and scans are on demand.

## Threat model notes

* **Slack (or any page script) attacking the extension:** the shadow root is *closed*, nothing is web-accessible, no
  messaging from page to extension is accepted (the only runtime message is from our own content script and is checked
  against `sender.id`).
* **Malicious data in storage/import:** sanitized on every read; unknown fields dropped; size limits (100 sections, 3000 items, 5 MB import).
* **Supply chain:** zero runtime dependencies, no build step, no remote code. The only generated file is `src/ui/styles.js`
  (CSS embedded as a string by `tools/build-styles.js`; a test fails if it drifts from `src/ui/css/ui.css`).
* **Confidential metadata:** conversation names/IDs are stored locally and appear in exports. Exports are plain JSON - protect them.

## Not covered / honest caveats

* The extension has not been run against the real Slack web client by the author of this build (see [TESTING.md](TESTING.md)).
  Slack can change its markup; the adapter then fails safe (no list discovery, manual add still works).
* A browser extension with a content script on `app.slack.com` can, in principle, read that page. This one is written not to
  and is tested not to, but you are trusting this source. Review it - it is small, dependency-free and unminified.
* Developer-mode extensions are not auto-updated or signed by Chrome Web Store review.

## Reporting a problem

Open an issue with the output of ⓘ → *Copy diagnostics* (no names or IDs are included).
