# Testing

## What was tested, and how

The automated suite loads the **real extension** into **real Chrome** (Chrome for Testing 153, Playwright) and drives it
against `tests/fixtures/mock-slack.html`, a small single-page app that imitates Slack's structure: sidebar links, a
client-side router using `history.pushState`, a message pane containing secret text and a link, a composer with an unsent
draft, and switches for delayed rendering, sidebar re-rendering, a router that ignores clicks, and a missing sidebar.
The harness serves it as `https://app.slack.com/client/...`, records every network request and aborts anything else.
**No real Slack, no work account, no confidential conversations are used.**

Run it: `node --test tests/unit/*.test.js` and `node --test --test-concurrency=1 tests/e2e/*.test.js`
(e2e needs Playwright and Chrome; set `PLAYWRIGHT_PATH` / `CHROME_PATH` if they are not at the defaults in `tests/e2e/harness.js`).
Most e2e tests load a temporary copy of the extension whose only difference is `SHADOW_MODE = 'open'` (so Playwright can
pierce the shadow root); a test asserts the shipped file uses `'closed'`, and one e2e test runs the unmodified folder.
**Because "open" can hide bugs that only exist with a closed root** (it did: see the 1.0.1 changelog), `closed-shadow.test.js` keeps the root
**closed** and drives it with real (trusted) mouse and keyboard input, reading element positions from the extension's isolated world
over the DevTools protocol. The mock Slack imitates Slack's "type anywhere → focus the message box" behavior.

### Results (this build)

| Suite | Tests | Result |
|---|---|---|
| Unit - data model (sections, items, pins, hide, colors, labels, names, sanitizing, import/export) | 13 | pass |
| Unit - Slack link/title parsing | 5 | pass |
| Static - manifest, permissions, banned APIs, syntax of every JS file, generated CSS in sync | 13 | pass |
| E2E - organizer | 9 | pass |
| E2E - top strip | 8 | pass |
| E2E - navigation / no reload / fast in-app switch / reload fallback | 22 | pass |
| E2E - pinned, hide, colors & labels (incl. computed swatch colors) | 8 | pass |
| E2E - security & isolation | 8 | pass |
| E2E - popup / options / backup | 6 | pass |
| E2E - smoke | 1 | pass |
| E2E - closed shadow root (shipped configuration), real mouse + keyboard | 9 | pass |
| **Total** | **102** | **102 pass, 0 fail** |

### Coverage against your checklist

**Custom organizer** - create, rename (double-click), delete (confirmation), reorder (menu **and** drag & drop), collapse/expand,
add channels / DMs / groups (menu, drag from Slack's sidebar list, add by link, add the open conversation), move between
sections (menu and drag), remove, persistence across reload, two-tab sync, per-workspace separation.

**Top navigation** - every section appears in organizer order; created / renamed / deleted / reordered sections update the strip
immediately; dropdown opens directly below its button, compact; shows names, labels, color dots; click switches sections;
hover-switch; outside click and Escape close; selecting closes; keyboard navigation; 40 sections: still one 28 px row, no overlap,
no truncated labels, arrows + wheel scrolling + "all sections" menu.

**Navigation (the success criterion)** - channel → DM → group → channel via the strip. After each run four independent signals
confirm **no full document reload**: a per-document marker set by the page, `performance.timeOrigin`, the page `load` event
count (stays 1), and no extra tab. Also: page JS state survives, the strip element is the very same node after route changes,
browser Back/Forward work, Slack's own navigation still works and the highlight follows it, Slack re-rendering its sidebar,
a click before Slack's sidebar exists loads at once without waiting, exactly one click on Slack's own anchor. Fast switch: an unlisted conversation opens in-app in ~0.1 s on the mock (asserted < 1 s), also when the click is ignored, Back works, a Slack that ignores `popstate` is detected → page load, failures remembered, setting off → straight to load. Fail-safes (both switches off): conversation not in Slack's sidebar → message, no
reload; Slack ignoring the click → default page load cancelled, no reload; reload only happens with the opt-in. A mutation test
(removing the click guard) made the corresponding test fail, proving it can detect a reload.

**Pinned** - pin/unpin channels and DMs, reorder (strip menu + organizer drag), navigate without reload, persistence, "menu" style.

**Hide and collapse** - hide/restore (+ Undo), hidden pins disappear and return, collapsed state persists; Slack's DOM, title and
network activity are unchanged by hiding.

**Colors and labels** - assign, change, add, edit (presets), remove; indicators in dropdowns; section colors; persistence; hostile
label text stays inert.

**Security** - see [SECURITY.md](SECURITY.md): zero DOM mutations across a full session; byte-identical Slack DOM; no listeners on Slack
nodes (inspected via DevTools Protocol in the extension's isolated world); no message/draft/in-message-link data in the UI,
diagnostics or storage; zero external requests; only the `storage` permission; OFF leaves the document identical to a never-installed
page and 0 listeners; closed shadow root in the shipped build; no polling and no scans from message-pane activity.

### Not covered by automation (needs you)

* The **real Slack web client**: its actual sidebar markup, router, virtualized lists, Enterprise Grid, themes, accessibility settings.
* Other Chromium browsers and versions (only Chrome for Testing 153 was used).
* Long-running memory behavior over days (the design avoids polling and per-route re-mounts; a soak test was not run).
* Visual review on high-DPI/very small windows beyond the screenshots in `docs/screenshots`.

## Manual verification in your real workspace

About 10 minutes. Do this once after installing. Nothing here sends or changes anything in Slack.

1. **Strip appears.** Open Slack in the browser, reload. A 28 px bar is at the top. Click ⓘ - *Sidebar* should say "recognised" with a count.
   (If it says "wasn't recognised", note it and use the manual add path in step 3.)
2. **Header not covered.** Slack's top bar (search, etc.) must be fully visible below the strip, and the composer fully visible at the bottom. If the layout looks wrong, untick ⓘ → *Make room* (overlay).
3. **Create & add.** `≡` → create "Test", drag two channels and a DM into it. Confirm they show in the strip's dropdown.
4. **No-reload navigation (the key check).** Open DevTools → Console, run `window.__spx_probe = 1`. Click a conversation in a dropdown. In Slack you should land on it and
   `window.__spx_probe` must still be `1` (a reload would reset it to `undefined`). Repeat for a DM. The tab must not reload (no flash, Slack header doesn't re-initialize).
5. **Unlisted conversation (the speed check).** Put a conversation Slack doesn't currently list into a section (e.g. via *Add by link*), run `window.__spx_probe = 1`, and click it. If `__spx_probe` is still `1` and it opened in under a second, the fast switch works on real Slack. If the page reloaded, Slack ignored it (ⓘ → Copy diagnostics shows `nav.soft.fail`); after two such failures the strip goes straight to the reload. With Settings → "Open conversations Slack isn't listing…" off you get a short message instead and nothing happens.
6. **Slack unaffected.** Compare Slack with the strip on and off (⏻): sidebar, unread badges, channel mute/star states, and message sending behave identically. Opening/closing dropdowns must not mark anything as read.
7. **Escape.** With a dropdown open, press Esc: only the dropdown closes. With nothing of ours open, Esc behaves as normal Slack.
8. **Persistence.** Reload and restart the browser: sections, pins, colors, labels are still there.
9. **Off / on.** ⏻ removes everything instantly; the toolbar popup switch brings it back with data intact.
10. **Network.** DevTools → Network: filter by the extension (or "chrome-extension"): there must be no requests initiated by it. Extension card → *Details* → *Permissions* should list only "Storage" plus access to `app.slack.com`.

If any step fails, copy ⓘ → *Copy diagnostics* and note the step; the extension fails safe in every case except (2), which is cosmetic.
