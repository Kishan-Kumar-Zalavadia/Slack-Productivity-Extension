# Architecture

Manifest V3 · vanilla JavaScript · Shadow DOM · `chrome.storage.local` · **no build step, no dependencies**.

```
manifest.json
background/service-worker.js     opens the options page on request (only job)
popup/ options/                  extension pages: on/off switch; settings, backup, reset
src/
  shared/   constants · util · icons · model · storage      (no Slack knowledge)
  core/     safety · store                                    (runtime state + fault containment)
  slack/    adapter · navigator                               (the ONLY code that looks at Slack)
  ui/       styles(generated) · layers · dnd · panels · strip · organizer
  content/  main.js                                           (Extension UI Manager, entry point)
tools/      build-styles.js · make-icons.js                   (dev-time only)
tests/      unit/ · e2e/ · fixtures/mock-slack.html
```

Content scripts are loaded in dependency order by the manifest into one isolated world and share a single `SPX` namespace.

## Modules (mapping to the requested architecture)

| # | Requested module | Implementation |
|---|---|---|
| 1 | Extension UI Manager | `content/main.js` - creates the single shadow-DOM host, wires modules, mount/unmount (OFF switch), theme/layout |
| 2 | Top Navigation Manager | `ui/strip.js` - renders pins, section buttons, dropdowns, overflow; **reads only the store** |
| 3 | Organizer Manager | `ui/organizer.js` - management drawer; writes only through the store |
| 4 | Section Management | `shared/model.js` (create/rename/recolor/reorder/delete/collapse) |
| 5 | Drag-and-Drop Manager | `ui/dnd.js` - one delegated HTML5 DnD handler; computes target + before/after; the organizer decides the meaning. Every drag action has a menu equivalent. |
| 6 | Pinned Items Manager | `shared/model.js` (`pin/unpin/movePin`) + chips/menu in `strip.js`, list in `organizer.js` |
| 7 | Colors & Labels Manager | `shared/model.js` (validated color ids, labels) + `ui/panels.js` (editor) ; palette in `constants.js`/`ui.css` |
| 8 | Slack Read-only Adapter | `slack/adapter.js` |
| 9 | Client-side Navigation Manager | `slack/navigator.js` |
| 10 | Local Storage Manager | `shared/storage.js` (the only `chrome.storage` user) + `core/store.js` (persistence + cross-tab sync) |
| 11 | Safety & Recovery Manager | `core/safety.js` |

## Single source of truth

`core/store.js` holds preferences and the model of the **current workspace**. The strip, organizer and every popover
only *read* it and change it through `store.mutate(fn)`, which edits a clone, garbage-collects unreferenced items, swaps
it in, notifies subscribers synchronously and persists asynchronously. So the strip can never disagree with the organizer
and a rename/reorder/delete shows up in both immediately. Other tabs and the options page converge through
`chrome.storage.onChanged` (own writes are recognized by a revision token and ignored).

### Data model (per Slack workspace, key `spx:ws:<teamId>`)

```
{ v, teamId, rev, updatedAt,
  sections: [ { id, name, color, collapsed, items: [convId, …] } ],   // order = strip order
  items:    { [convId]: { id, kind, name, nameLocked, color, label, hidden } },   // each conversation stored ONCE
  pinned:   [convId, …] }
```

Sections and pins reference items by id, so nothing is duplicated. A conversation is in at most one section; pinning is
independent. Items referenced by nothing (no section, not pinned, not hidden) are removed. Preferences live in `spx:prefs`.
Everything coming from storage or an import is passed through `sanitizeWorkspace`/`sanitizePrefs`.

## Isolation

One host element `<slack-productivity-strip>` is appended to `<html>` (not `<body>`, which Slack may re-render). Its
**closed** shadow root contains the strip, organizer and a top layer for dropdowns/menus/popovers/toasts. CSS is a
constructable stylesheet adopted into that shadow root only; `src/ui/styles.js` embeds the CSS as a string
(generated from `src/ui/css/ui.css`) so that **no extension file needs to be web-accessible**. All DOM is built with
`createElement`/`textContent` - never HTML strings. The strip is `position: fixed`. Default layout is
"reserve space": one adopted stylesheet on the document (`html { padding-top: 28px; box-sizing: border-box; scrollbar-width: none }`)
moves Slack below the strip, removed on OFF; the alternative "overlay" mode adds nothing to the page.

## Slack read-only adapter

* Conversation links are recognized by URL shape (`/client/<team>/<C|D|G id>`), with a fallback heuristic that only accepts
  visible links in the left ~45 % of the screen and ignores anything inside `main`, message containers, composer, dialogs, menus.
* Names come from specific name elements, then `aria-label`, then the first text node - never the link's whole `textContent`.
* **Scoped observation:** known sidebar selectors first, otherwise the nearest common ancestor of the links. One
  `MutationObserver` (`childList`) on that container, debounced 400 ms. If the container would be the whole page, nothing is observed.
* **Delayed init / re-render:** retries with back-off for ~55 s then stops (state `unrecognized`, shown only behind ⓘ). If the
  container is detached the search restarts.
* The adapter only produces `{teamId, convId, kind, name}` records and can return Slack's anchor element for a conversation; it never writes.

## Client-side navigation (the key design)

`navigator.navigate(convId)`:
1. Already open → no-op.
2. Find Slack's own sidebar `<a>` for that conversation (read-only lookup).
3. Dispatch one synthetic `click` on it. Slack's own router handles it exactly as a user click → in-app navigation, no reload.
4. A listener on `window` (bubble phase, **only for that one event object**) checks whether Slack called `preventDefault()`.
   If Slack did **not** handle it, we `preventDefault()` so the browser's default action - a full page load - never happens.
5. Success is confirmed by the route actually changing (Navigation API `currententrychange`, read-only), with a 1.6 s timeout.
6. There is no waiting: if the link isn't there at that moment, the next step starts immediately.
7. If there is no link, or Slack did not handle the click: `history.pushState` of `/client/<ids>/<conversation>` + a synthetic `popstate`
   (what Back/Forward do) so Slack's own router reacts; verified by `document.title` changing within 1.2 s. Outcomes are counted in
   `spx:navstats` (`{ok, fail}`); after 2 failures with 0 successes this step is skipped. Controlled by `softNav` (default on).
8. Otherwise the conversation is opened with `location.assign('/client/<ids>/<conversation>')`
   (Enterprise-style paths keep their shape). That is a normal page load of a normal Slack URL - a reload, so it is the last resort.
   It is controlled by the `allowReloadFallback` preference (default on; with it off the strip shows a short message instead).

The only history use is the single `pushState` + `popstate` in step 7; no internal router/React access, no private endpoints.

## Keyboard isolation

Slack moves focus to its message box when you type with nothing editable focused. Events from inside a shadow root are retargeted to the
host element, which is not editable, so `main.js` stops keyboard/input/paste/composition events that come from our *text fields* at the shadow boundary (`isolateKeyboard`); events from buttons pass through so Slack's shortcuts keep working.
Escape handling for our own surfaces happens earlier, in the capture phase, in `layers.js`.

## Fault containment (`core/safety.js`)

* Every callback that Slack or the browser can trigger is wrapped in `guard()`.
* Error budget: 6 errors within 10 s → the visual layer for that page is removed (data and preferences untouched).
* Extension reload/update while Slack is open → context invalidation is detected and the content script tears itself down.
* Diagnostics: in-memory ring buffer + counters, never persisted or transmitted, no names/ids.
* Error listeners are installed only while mounted and only react to errors originating in the extension's own files.

## Transient UI (`ui/layers.js`)

One surface at a time (dropdown / menu / popover). While open: outside `pointerdown` closes it (the click still reaches its
target; with a *closed* shadow root this takes two listeners - the window sees events from our UI retargeted to the host and ignores them,
and a listener on the shadow root, which sees the full event path, decides whether the press was on the open surface or its anchor), `Escape` closes it and is consumed so Slack does not also act on it, `resize` closes it. The listeners exist only while
something is open. Selecting an item closes the dropdown immediately. Hover-switching between sections works like a bookmarks
bar, and a click right after a hover-switch keeps the dropdown open.

## Performance

No timers or polling in steady state; no listeners on Slack nodes; the observer only watches the sidebar; renders are
small full re-renders of the strip (tens of nodes) triggered by store changes; the strip is never re-mounted on route changes.
E2E checks: 0 scans while idle, 0 scans from 300 message-pane mutations, one debounced scan after a sidebar change.
