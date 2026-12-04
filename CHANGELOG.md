# Changelog

## 1.0.6

### Changed
* **Slack now starts below the strip.** The strip used to float over the top 28 px of Slack (its top bar / search). "Reserve space" is now the
  default: one page-padding rule (`html{padding-top:28px}`) moves Slack down so nothing of Slack is covered. The ⓘ popover's "Make room"
  checkbox (and Settings → Strip position) switches back to the overlay. Preferences saved before 1.0.6 only ever held the old default, so
  they are migrated to the new default (prefs version 3); an explicit choice made from 1.0.6 on is respected.
* If Slack sizes its layout with `100vh`, the page becomes 28 px taller than the window; the document scrollbar is hidden so it does
  not show, and nothing is clipped.

## 1.0.5

### Fixed
* **Instant reload only worked once.** After a page load Slack's sidebar takes a few seconds to appear, and during that time the
  navigator waited up to 2.5 s for a sidebar link before falling back to the page load. So the first click in a long-open tab was
  instant, but every click made shortly after a reload waited. The wait is removed: if Slack isn't listing the conversation at the
  moment of the click, the page load starts immediately, every time. (Trade-off: a click on a *listed* conversation in the first
  seconds after Slack loads, before its sidebar exists, now loads the page instead of switching in-app.)
* New tests: repeated clicks right after fresh loads never wait (< 900 ms each).

## 1.0.4

### Changed
* **Unlisted conversations start loading immediately.** Clicking a conversation Slack isn't listing now begins the page load right away:
  no waiting for the sidebar (that wait now only applies in the first seconds after Slack itself loads) and no fast-switch attempt.
* **Fast in-app switching is now off by default** (it did not work on a real Slack, and its ~1.2 s check delayed the reload). It remains
  available as an opt-in setting. Preferences saved by 1.0.3 are treated as off unless you turn it on.
* New test: with default settings, click → new page starts in < 700 ms (mock).

## 1.0.3

### Added
* **Fast switching for conversations Slack isn't listing.** Instead of reloading the page (about 5 s), the strip now pushes the
  conversation's Slack URL with the standard History API and fires `popstate`, which Slack's own router handles like Back/Forward.
  Success is verified by the tab title changing; if Slack doesn't react within ~1.2 s the page-load fallback runs, and after two
  failures with no success the fast path is skipped (counters in `spx:navstats`). New setting "Fast switching…" (`softNav`, default on).
  Verified against the mock Slack only (≈0.1 s there); real-Slack behavior is unverified.
* Mock Slack mode `?nopop=1` (router ignores `popstate`) and 6 new navigation tests.

### Changed
* Static test now allows `history.pushState` / `location.replace` only in `navigator.js`.

## 1.0.2

### Fixed
* **Color pickers showed no colors.** Section color (⋯ menu → Color…, and the color dot), the conversation Color & label editor and the
  organizer's section-color dot were all transparent: the base reset for buttons (`.spx button { background: none }`) out-ranked the
  swatch styles. The reset now has zero specificity (`:where(.spx) button`). The same bug had flattened the backgrounds of the
  Cancel/Done buttons and the colour of "Rescan"-style links; those are fixed too. A new test checks the *computed* color of every
  swatch (and fails on the old CSS).

### Changed
* **Conversations open even when Slack isn't listing them.** Previously the strip showed "Slack isn't showing that conversation in its
  sidebar…". Now the order is: (1) click Slack's own sidebar link - an in-app navigation, no reload; (2) if Slack's sidebar is still
  rendering, wait up to ~2.5 s for the link instead of giving up; (3) if there is no link, or Slack ignored the click, load the
  conversation's Slack URL (this reloads the page). Enterprise-style `/client/<enterprise>/<workspace>/…` paths keep their shape.
* The fallback in (3) is now **on by default** (it used to be opt-in). Settings → "Open conversations Slack isn't listing by loading
  the page" turns it off, which restores the short message instead of a reload. Preferences saved by 1.0.0/1.0.1 are migrated
  (there, "off" was only the default); an explicit choice made from 1.0.2 on is respected.

### Tests
* New: swatch visibility, default fallback (lands on the right conversation), Slack-ignores-click fallback, in-app-wins-when-listed,
  Enterprise path, prefs migration. Changed: the delayed-sidebar test now expects a successful in-app navigation. Total suite: 93 tests.

## 1.0.1

Fixes three problems found in real use. All three only happened in the shipped build (closed Shadow DOM) and were not
caught earlier because the first end-to-end suite ran a copy with an *open* shadow root.

### Fixed
* **Typing went into Slack's message box.** Slack moves focus to the composer when you type while nothing editable is focused;
  events from inside a shadow root are retargeted to the host element, so Slack took our inputs for "nothing editable".
  Keyboard, input, paste and composition events that originate in one of the extension's *text fields* now stop at its shadow boundary.
  Buttons are deliberately not isolated, so Slack's own shortcuts (Esc, Ctrl/Cmd+K) keep working while focus is on the strip.
* **Menus and popovers closed as soon as you clicked them** (section ⋯ menu, rename / color / collapse / delete, "add this
  conversation", the style editor, even dropdown items). Outside-click detection relied on `composedPath()`, which does not expose
  the contents of a *closed* shadow root to listeners outside it, so every click inside our own popup looked like an outside click.
  Detection now uses two listeners: a window listener (target is not our host → outside) and a shadow-root listener (complete path).
* **Pressing Enter in "New section name" created the section but the organizer list did not redraw** (the strip did). The redraw
  was being deferred to protect typing; it is now forced after adding and focus returns to the field so you can add the next one.

### Tests
* New `closed-shadow.test.js` (9 tests): drives the *closed* shadow root with real mouse and keyboard through the DevTools protocol.
  The mock Slack now also imitates the "type anywhere → focus the message box" behavior. The tests failed before the fixes (6 of 8)
  and pass after. Total suite: 89 tests.

## 1.0.0

Initial release - a new project, not derived from any earlier prototype.

### Added
* Bookmark-style top strip: sections in organizer order, dropdowns with names, labels and color indicators, hover/click switching,
  outside-click / Escape closing, keyboard navigation, horizontal scrolling with arrows and an "all sections" menu.
* Client-side navigation through Slack's own sidebar links, with fail-safe cancellation of accidental page loads and an opt-in reload fallback.
* Organizer drawer: sections (create, rename, delete with confirmation, reorder, collapse, color), channels/DMs/groups
  (add, move, remove, rename display name), drag and drop **and** menu equivalents, add by link, add the open conversation.
* Pinned quick access (chips or one menu), reorderable, persisted.
* Hide / restore (extension UI only), with Undo.
* Colors (9) and labels for sections and conversations.
* ⓘ information popover (status, rescan, copy diagnostics) instead of warning banners.
* One-click OFF switch (strip, toolbar popup, settings); disabling never deletes data.
* Settings: theme, pinned style, position (overlay / reserve space), reload fallback; export/import; reset preferences; delete data.
* Safety manager: guarded callbacks, error budget, context-invalidation teardown.
* Documentation and an automated suite: 30 unit/static tests and 50 end-to-end tests against a mock Slack in real Chrome.

### Security / privacy
* Closed Shadow DOM, no Slack DOM mutation, no listeners on Slack nodes, no network, `storage` as the only permission,
  no web-accessible resources, strict sanitization of stored/imported data.
